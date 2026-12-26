"""Every document resource's `upload/` (specs/ACTIVITIES.md §5, act-6b; `temp` A-165).

The old `upload_file` took any doctype as data (`backend/crm_app/api/upload.py:59-189`); v2
serves it on each document resource (`core.mixins.UploadMixin`, S24), asking that resource's own
rule for write on the record `docname` names, or on a candidate when the name is not saved yet
(`upload.py:66-77`). A-165's floor: every one of the 45 resources (34 in act-6b; Email Template joined in act-9, Assignment Rule in act-10, Tag in act-11, CRM Dashboard in DASHBOARD's dash-1, Data Import in DATA_IMPORT's di-2, CRM Telephony Agent in INTEGRATIONS' int-1, the four Facebook ones in int-5, WhatsApp Message in int-7) (the route exists, a refused
caller, a permitted caller attaches and the File row names the record), and the eleven SALES
callers on a lead, a deal, a contact, a lead source (PE-49 option B: a Sales User may not
attach), a manager-only settings resource (CRM Service Level Agreement), a task, and a name not
saved yet. New tests: the old ones test the single old path (`tests/test_upload_file.py`).
"""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from activities.models import CRMTask, File
from contacts.models import Contact
from core.doctypes import doctype_of
from sla.models import CRMServiceLevelAgreement
# The File matrix's `world` fixture (the hierarchy, the rep's lead and deal).
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401

pytestmark = pytest.mark.django_db

#: The 45 resources that take an upload (every document resource but the four settings
#: records and `files/`, whose `upload/` attaches to nothing).
EXPECTED = {
    "User", "CRM Invitation", "CRM Sales Hierarchy", "Country", "Language", "Currency",
    "Email Account", "CRM Fields Layout", "CRM Form Script", "CRM Global Settings",
    "CRM View Settings", "Salutation", "Gender", "Address", "Contact", "CRM Industry",
    "CRM Territory", "CRM Organization", "CRM Lead Status", "CRM Deal Status", "CRM Lead Source",
    "CRM Lost Reason", "CRM Product", "CRM Lead", "CRM Deal", "CRM Communication Status",
    "CRM Holiday List", "CRM Service Level Agreement", "CRM Notification", "CRM Task",
    "FCRM Note", "CRM Call Log", "Comment", "Communication", "Tag",
    "Email Template", "Assignment Rule", "CRM Dashboard", "Data Import",
    "CRM Telephony Agent", "Facebook Page", "Facebook Lead Form", "Lead Sync Source",
    "Failed Lead Sync Log", "WhatsApp Message",
}
UNSAVED = "new-zz-record-1"
#: Resources whose rule lets every signed-in caller write a record not saved yet: CRM Global
#: Settings is open to every role by design (`Access.open`, upstream's role table), and a Comment,
#: Communication or WhatsApp Message naming no parent passes the deferring rule. Their refused caller is the
#: signed-out one (401).
OPEN_TO_EVERY_ROLE = {"Comment", "Communication", "CRM Global Settings", "WhatsApp Message"}
MANAGERS = {"manager_above", "sales_manager_outside_tree", "sysmgr", "administrator"}


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def _upload_routes():
    """Each production `upload/` route that attaches, by doctype: `api/v1/` + the router's
    `^<prefix>/upload/?$`."""
    from django.urls import URLResolver, get_resolver

    found = {}

    def walk(patterns, prefix=""):
        for pattern in patterns:
            if isinstance(pattern, URLResolver):
                walk(pattern.url_patterns, prefix + str(pattern.pattern))
                continue
            viewset = getattr(pattern.callback, "cls", None)
            actions = getattr(pattern.callback, "actions", {}) or {}
            if viewset is not None and actions.get("post") == "upload" and getattr(viewset, "upload_attaches", True):
                route = (prefix + str(pattern.pattern)).lstrip("^").replace("^", "")
                route = route.replace("/?$", "/").replace("$", "")
                found[doctype_of(viewset.serializer_class.Meta.model)] = (viewset, "/" + route)

    walk(get_resolver("config.urls").url_patterns)
    return found


def _post(client, url, docname=None, name="zz-any.txt"):
    data = {"file": SimpleUploadedFile(name, b"ZZ any", content_type="text/plain")}
    if docname is not None:
        data["docname"] = docname
    return client.post(url, data, format="multipart")


def test_exactly_the_45_resources_serve_upload():
    assert set(_upload_routes()) == EXPECTED


def test_every_resource_refuses_one_caller_and_lets_another_attach(world, administrator, make_user, api, api_as, media):  # noqa: F811
    """For each resource, over a name not saved yet: the caller its rule refuses gets 403
    "Not permitted to write {doctype}" and no row; the caller it permits gets the File row,
    naming the record (doctype and name)."""
    users = {name: _caller(name, world, administrator, make_user) for name in ("norole", "owner", "sysmgr", "administrator")}
    for doctype, (viewset, url) in sorted(_upload_routes().items()):
        candidate = viewset.serializer_class.Meta.model()
        verdicts = {name: viewset.has_object_rule(user, candidate, "write") is not False for name, user in users.items()}
        assert not all(verdicts.values()) or doctype in OPEN_TO_EVERY_ROLE, (doctype, verdicts)
        assert any(verdicts.values()), (doctype, verdicts)
        File.objects.all().delete()
        signed_out = _post(api, url, docname=UNSAVED)
        assert signed_out.status_code == 401 and not File.objects.exists(), (doctype, signed_out.content[:200])
        for name, allowed in verdicts.items():
            File.objects.all().delete()
            response = _post(api_as(users[name]), url, docname=UNSAVED)
            if allowed:
                assert response.status_code == 200, (doctype, name, response.content[:300])
                row = File.objects.get(file_name="zz-any.txt")
                assert (row.attached_to_doctype, row.attached_to_name) == (doctype, UNSAVED), doctype
            else:
                assert response.status_code == 403, (doctype, name, response.content[:300])
                assert response.json()["message"] == f"Not permitted to write {doctype}", doctype
                assert not File.objects.exists(), doctype


def _targets(world, administrator):  # noqa: F811
    """The seven targets of A-165's matrix, each with who may attach to it."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Upload")
    task = CRMTask(title="ZZ Upload task")
    task.save(user=administrator)
    agreement = CRMServiceLevelAgreement.objects.first()
    if agreement is None:
        agreement = CRMServiceLevelAgreement(sla_name="ZZ Upload SLA", apply_on="CRM Lead")
        agreement.save(user=administrator)
    crm_role = {name for name in CALLERS if name != "norole"}
    return {
        "lead": ("leads", world["lead"].name, {name for name, ok in CALLERS.items() if ok}),
        "deal": ("deals", world["deal"].name, {name for name, ok in CALLERS.items() if ok}),
        "contact": ("contacts", contact.name, crm_role),
        "lead source": ("lead-sources", "Email", MANAGERS),
        "sla": ("service-level-agreements", agreement.name, MANAGERS),
        "task": ("tasks", str(task.pk), crm_role),
        "unsaved lead": ("leads", "new-crm-lead-1", crm_role),
    }


@pytest.mark.parametrize("caller", list(CALLERS))
def test_the_eleven_callers_on_seven_targets(world, administrator, make_user, api_as, media, caller):  # noqa: F811
    client = api_as(_caller(caller, world, administrator, make_user))
    for label, (resource, docname, allowed) in _targets(world, administrator).items():
        File.objects.all().delete()
        response = _post(client, f"/api/v1/{resource}/upload/", docname=docname)
        if caller in allowed:
            assert response.status_code == 200, (label, caller, response.content[:300])
            row = File.objects.get(file_name="zz-any.txt")
            assert row.attached_to_name == docname, label
        else:
            assert response.status_code == 403, (label, caller, response.content[:300])
            assert not File.objects.exists(), label
