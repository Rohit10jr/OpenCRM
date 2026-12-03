"""`POST <resource>/<name>/delete-attachment/` (specs/ACTIVITIES.md §3.7, §5, §6 act-7 row; `temp`
A-165's floor).

The old `crm.api.delete_attachment` (`backend/crm_app/api/misc.py:126-146`) took the doctype
and the name as data; v2 serves it on every resource that takes an upload
(`core.mixins.DeleteAttachmentMixin`, S24). A missing record or a refused write is 403 "You
don't have permission to delete this attachment" (`misc.py:139-142`); the File rows at that
URL on that record go by queryset, so no "Attachment Removed" comment; the answer is null.

Ported: `test_delete_attachment_requires_write_on_the_parent`
(`backend/tests/test_phase3_endpoints.py:701-720`, the only old test that calls the path;
`:179` and `:259` pin the dotted path's registration and signature, which v2 has no form of).
The rest is new, A-165's floor as `tests/test_upload_resources.py` has it for `upload/`:
every resource (the route exists; a refused caller gets 403 and the row stays; a permitted
caller deletes the row at that URL on that record and not one on another record), and the
eleven SALES callers on a lead, a deal, a contact, a lead source (PE-49 option B: a Sales User
may not), a service level agreement and a task.
"""

import re
from datetime import date, time

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from activities.models import Comment, CRMTask, File
from contacts.models import Contact
from core.doctypes import doctype_of
from sales.models import CRMLead, CRMLeadStatus
from sla.models import CRMServiceLevelAgreement
from tests.test_file_protection import CALLERS, _caller, world  # noqa: F401
from tests.test_upload_resources import EXPECTED as UPLOAD_RESOURCES
from tests.test_upload_resources import MANAGERS, OPEN_TO_EVERY_ROLE

pytestmark = pytest.mark.django_db

URL = "/private/files/zz-attached.pdf"
OTHER_URL = "/private/files/zz-kept.pdf"
REFUSED = "You don't have permission to delete this attachment"
#: A record the File rows of "another record" name; it need not exist.
ELSEWHERE = "zz-another-record"


@pytest.fixture(autouse=True)
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    return tmp_path


def _attach(doctype, name, url=URL, *, content=None, user):
    row = File(file_url=url, is_private=True, attached_to_doctype=doctype, attached_to_name=str(name))
    if content is not None:
        row.file_name, row.file_url = url.rsplit("/", 1)[-1], ""
        row._content = content
    row.save(user=user)
    return row


def _delete(client, resource_url, file_url=URL):
    return client.post(f"{resource_url}delete-attachment/", {"file_url": file_url}, format="json")


# --- ported -----------------------------------------------------------------------------------


def test_delete_attachment_requires_write_on_the_parent(auth_api, bob, administrator):
    status = CRMLeadStatus.objects.get(pk="New")
    lead = CRMLead(first_name="Bobs", lead_owner=bob, status=status)
    lead.save(user=administrator)
    File(file_url="/files/x.pdf", attached_to_doctype="CRM Lead", attached_to_name=lead.name).save(
        user=administrator
    )

    response = auth_api.post(
        f"/api/v1/leads/{lead.name}/delete-attachment/", {"file_url": "/files/x.pdf"}, format="json"
    )
    assert response.status_code == 403
    assert File.objects.filter(file_url="/files/x.pdf").exists()


# --- the one route: answer, scope, bytes, verbs ------------------------------------------------


def test_a_writer_deletes_the_rows_at_that_url_on_that_record_only(world, administrator, api_as, media):  # noqa: F811
    """`misc.py:144-146`: the filter is URL, doctype and name. A row at the URL on another
    record, and a row at another URL on this one, stay. The bytes only the deleted row named
    go (the pre_delete receiver); no "Attachment Removed" comment, a queryset delete."""
    rep, lead, deal = world["users"]["rep"], world["lead"], world["deal"]
    gone = _attach("CRM Lead", lead.name, content=b"ZZ only here", user=administrator)
    url = gone.file_url
    on_deal = _attach("CRM Deal", deal.name, url, user=administrator)
    other_url = _attach("CRM Lead", lead.name, OTHER_URL, user=administrator)
    path = media / url.removeprefix("/")
    assert url.startswith("/private/files/") and path.exists()
    assert on_deal.file_url == url and on_deal.content_hash == gone.content_hash

    response = _delete(api_as(rep), f"/api/v1/leads/{lead.name}/", url)

    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": None}
    assert not File.objects.filter(pk=gone.pk).exists()
    assert File.objects.filter(pk__in=[on_deal.pk, other_url.pk]).count() == 2
    assert path.exists(), "the deal's row still names the bytes"
    assert not Comment.objects.filter(comment_type="Attachment Removed").exists()

    response = _delete(api_as(rep), f"/api/v1/deals/{deal.name}/", url)
    assert response.status_code == 200
    assert not path.exists(), "the last row naming them took the bytes"


def test_a_missing_record_is_refused_with_the_same_message(world, api_as):  # noqa: F811
    """`misc.py:139-142`: no record and no write are one answer."""
    response = _delete(api_as(world["users"]["rep"]), "/api/v1/leads/CRM-LEAD-MISSING/")
    assert response.status_code == 403
    assert response.json()["message"] == REFUSED


def test_a_refused_caller_gets_the_old_message(world, api_as, administrator):  # noqa: F811
    """`docs/http/09_users_and_invitations.http` 7.3, verbatim."""
    lead = world["lead"]
    row = _attach("CRM Lead", lead.name, user=administrator)
    response = _delete(api_as(world["users"]["outsider"]), f"/api/v1/leads/{lead.name}/")
    assert response.status_code == 403
    assert response.json()["message"] == REFUSED
    assert File.objects.filter(pk=row.pk).exists()


def test_without_a_file_url_nothing_is_deleted(world, api_as, administrator):  # noqa: F811
    """Proposed PE-58: the old call raised on the missing argument (a 500,
    `frappe_core/method_views.py:63`); v2 runs the checks and deletes nothing."""
    lead = world["lead"]
    row = _attach("CRM Lead", lead.name, user=administrator)
    nameless = File(file_name="zz-no-url.txt", attached_to_doctype="CRM Lead", attached_to_name=lead.name)
    nameless.save(user=administrator)
    client = api_as(world["users"]["rep"])
    response = client.post(f"/api/v1/leads/{lead.name}/delete-attachment/", {}, format="json")
    assert response.status_code == 200, response.content[:300]
    assert response.json() == {"message": None}
    assert File.objects.filter(pk__in=[row.pk, nameless.pk]).count() == 2
    refused = api_as(world["users"]["outsider"]).post(f"/api/v1/leads/{lead.name}/delete-attachment/", {}, format="json")
    assert refused.status_code == 403, "the checks still come first"


def test_only_post_is_served(world, api_as, administrator):  # noqa: F811
    """The old DELETE never reached the function (spec §3.7); GET was never registered."""
    lead = world["lead"]
    row = _attach("CRM Lead", lead.name, user=administrator)
    client = api_as(administrator)
    url = f"/api/v1/leads/{lead.name}/delete-attachment/"
    assert client.delete(url, {"file_url": URL}, format="json").status_code == 405
    assert client.get(url, {"file_url": URL}).status_code == 405
    assert File.objects.filter(pk=row.pk).exists()


def test_signed_out_is_401(world, api, administrator):  # noqa: F811
    lead = world["lead"]
    row = _attach("CRM Lead", lead.name, user=administrator)
    assert _delete(api, f"/api/v1/leads/{lead.name}/").status_code == 401
    assert File.objects.filter(pk=row.pk).exists()


# --- every resource (A-165's floor) ------------------------------------------------------------


def _delete_attachment_routes():
    """Each production `delete-attachment/` route, by doctype: `api/v1/` + the router's
    `^<prefix>/(?P<pk>[^/.]+)/delete-attachment/?$`, with `{name}` for the record."""
    from django.urls import URLResolver, get_resolver

    found = {}

    def walk(patterns, prefix=""):
        for pattern in patterns:
            if isinstance(pattern, URLResolver):
                walk(pattern.url_patterns, prefix + str(pattern.pattern))
                continue
            viewset = getattr(pattern.callback, "cls", None)
            actions = getattr(pattern.callback, "actions", {}) or {}
            if viewset is None or actions.get("post") != "delete_attachment":
                continue
            route = (prefix + str(pattern.pattern)).replace("^", "")
            if "format" in route:
                continue
            route = re.sub(r"\(\?P<[^>]+>[^)]+\)", "{name}", route)
            route = route.replace("/?$", "/").replace("$", "")
            found[doctype_of(viewset.serializer_class.Meta.model)] = (viewset, "/" + route)

    walk(get_resolver("config.urls").url_patterns)
    return found


def _value(field, world):  # noqa: F811
    """A value for a required column, enough for a row the rule can be asked about."""
    kind = field.get_internal_type()
    if field.is_relation:
        related = field.related_model
        if related is get_user_model():
            return world["users"]["outsider"]
        return related._default_manager.first() or _record(related, world)
    if kind == "BooleanField":
        return False
    if kind == "DateTimeField":
        return timezone.now()
    if kind == "DateField":
        return date.today()
    if kind == "TimeField":
        return time(9)
    if kind in ("IntegerField", "BigIntegerField", "SmallIntegerField", "PositiveIntegerField",
                "DecimalField", "FloatField"):
        return 1
    if kind == "EmailField":
        return "zz-record@example.com"
    if kind == "JSONField":
        return {}
    text = f"zz-{field.model.__name__.lower()}"
    return text[: field.max_length] if getattr(field, "max_length", None) else text


def _record(model, world):  # noqa: F811
    """A row of `model` written without its save (no naming, no validation, no hooks): the
    action asks only that the record exists and what the resource's rule says about it. Every
    column the model requires gets a plain value; the name is fixed so the route can name it."""
    if model is get_user_model():
        return world["make_user"]("zz-target@example.com")
    values = {}
    for field in model._meta.concrete_fields:
        if field.primary_key:
            if field.get_internal_type() not in ("AutoField", "BigAutoField"):
                values[field.attname] = f"zz-{model.__name__.lower()}"
            continue
        if field.has_default() or field.null or (field.blank and not field.is_relation):
            continue
        values[field.name] = _value(field, world)
    if any(f.name == "owner" for f in model._meta.concrete_fields):
        values["owner"] = world["administrator"]
    (row,) = model._default_manager.bulk_create([model(**values)])
    return row


def test_exactly_the_resources_that_upload_serve_delete_attachment():
    """Every resource with `upload/` (the 35 that attach, and `files/`, whose `upload/`
    attaches to nothing: the old path took `doctype=File` too)."""
    assert set(_delete_attachment_routes()) == UPLOAD_RESOURCES | {"File"}


def test_every_resource_refuses_one_caller_and_lets_another_delete(world, administrator, make_user, api, api_as):  # noqa: F811
    """For each resource, over one of its rows: the callers its own rule refuses write get 403
    and the File row stays; the callers it permits delete the row at that URL on that record,
    and not the row at that URL on another record of the same doctype. For the three every
    role may write (`OPEN_TO_EVERY_ROLE`), the refused caller is the signed-out one (401),
    checked on every resource."""
    world = {**world, "administrator": administrator, "make_user": make_user}
    users = {name: _caller(name, world, administrator, make_user) for name in ("norole", "owner", "sysmgr", "administrator")}
    for doctype, (viewset, route) in sorted(_delete_attachment_routes().items()):
        record = _record(viewset.serializer_class.Meta.model, world)
        url = route.format(name=record.pk)
        verdicts = {name: viewset.has_object_rule(user, record, "write") is not False for name, user in users.items()}
        assert not all(verdicts.values()) or doctype in OPEN_TO_EVERY_ROLE, (doctype, verdicts)
        assert any(verdicts.values()), (doctype, verdicts)
        File.objects.filter(file_url=URL).delete()
        kept = _attach(doctype, record.pk, user=administrator)
        signed_out = api.post(url, {"file_url": URL}, format="json")
        assert signed_out.status_code == 401, (doctype, signed_out.content[:200])
        assert File.objects.filter(pk=kept.pk).exists(), doctype
        for name, allowed in verdicts.items():
            File.objects.filter(file_url=URL).delete()
            here = _attach(doctype, record.pk, user=administrator)
            elsewhere = _attach(doctype, ELSEWHERE, user=administrator)
            response = api_as(users[name]).post(url, {"file_url": URL}, format="json")
            if allowed:
                assert response.status_code == 200, (doctype, name, response.content[:300])
                assert response.json() == {"message": None}, doctype
                assert not File.objects.filter(pk=here.pk).exists(), (doctype, name)
            else:
                assert response.status_code == 403, (doctype, name, response.content[:300])
                assert response.json()["message"] == REFUSED, doctype
                assert File.objects.filter(pk=here.pk).exists(), (doctype, name)
            assert File.objects.filter(pk=elsewhere.pk).exists(), (doctype, name)


# --- the eleven SALES callers on six targets ---------------------------------------------------


def _targets(world, administrator):  # noqa: F811
    """A-165's targets, each with who may write it (as `test_upload_resources._targets`, without
    the name not saved yet: a missing record is refused here)."""
    contact = Contact.objects.create_for_user(user=administrator, first_name="ZZ Delete")
    task = CRMTask(title="ZZ Delete task")
    task.save(user=administrator)
    agreement = CRMServiceLevelAgreement.objects.first()
    if agreement is None:
        agreement = CRMServiceLevelAgreement(sla_name="ZZ Delete SLA", apply_on="CRM Lead")
        agreement.save(user=administrator)
    crm_role = {name for name in CALLERS if name != "norole"}
    writers = {name for name, ok in CALLERS.items() if ok}
    return {
        "lead": ("leads", "CRM Lead", world["lead"].name, writers),
        "deal": ("deals", "CRM Deal", world["deal"].name, writers),
        "contact": ("contacts", "Contact", contact.name, crm_role),
        "lead source": ("lead-sources", "CRM Lead Source", "Email", MANAGERS),
        "sla": ("service-level-agreements", "CRM Service Level Agreement", agreement.name, MANAGERS),
        "task": ("tasks", "CRM Task", str(task.pk), crm_role),
    }


@pytest.mark.parametrize("caller", list(CALLERS))
def test_the_eleven_callers_on_six_targets(world, administrator, make_user, api_as, caller):  # noqa: F811
    client = api_as(_caller(caller, world, administrator, make_user))
    for label, (resource, doctype, docname, allowed) in _targets(world, administrator).items():
        File.objects.filter(file_url=URL).delete()
        here = _attach(doctype, docname, user=administrator)
        elsewhere = _attach(doctype, ELSEWHERE, user=administrator)
        response = _delete(client, f"/api/v1/{resource}/{docname}/")
        if caller in allowed:
            assert response.status_code == 200, (label, caller, response.content[:300])
            assert response.json() == {"message": None}, label
            assert not File.objects.filter(pk=here.pk).exists(), label
        else:
            assert response.status_code == 403, (label, caller, response.content[:300])
            assert response.json()["message"] == REFUSED, label
            assert File.objects.filter(pk=here.pk).exists(), label
        assert File.objects.filter(pk=elsewhere.pk).exists(), label
