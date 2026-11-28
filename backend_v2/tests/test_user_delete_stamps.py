"""A user whose name stamps records stays undeletable, with upstream's sentence (DECISIONS
68 A; A-90 item 12; PE-41). New: no old test pins the sentence; the old backend answered
the database's PROTECT as "Cannot delete or cancel because User ... is linked with ...".
"""

from urllib.parse import quote

import pytest

from accounts.models import User
from contacts.models import Contact

pytestmark = pytest.mark.django_db
USERS = "/api/v1/users/"


def test_a_user_who_created_a_record_is_refused_with_the_disable_sentence(api_as, administrator, make_user):
    creator = make_user("creator@example.com", roles=["Sales User"])
    Contact(first_name="ZZ Stamped").save(user=creator)
    response = api_as(administrator).delete(f"{USERS}{quote(creator.pk)}/")
    assert response.status_code == 417
    assert response.json()["exc_type"] == "LinkExistsError"
    assert response.json()["message"] == "You can disable this User instead of deleting it."
    assert User.objects.filter(pk=creator.pk).exists()


def test_a_user_who_last_modified_a_record_is_refused_too(api_as, administrator, make_user):
    editor = make_user("editor@example.com", roles=["Sales User"])
    contact = Contact(first_name="ZZ Edited")
    contact.save(user=administrator)
    contact.save(user=editor)
    response = api_as(administrator).delete(f"{USERS}{quote(editor.pk)}/")
    assert response.status_code == 417
    assert response.json()["message"] == "You can disable this User instead of deleting it."


def test_a_user_who_stamps_nothing_is_deleted(api_as, administrator, make_user):
    unused = make_user("unused@example.com")
    response = api_as(administrator).delete(f"{USERS}{quote(unused.pk)}/")
    assert response.status_code == 200, response.content[:300]
    assert not User.objects.filter(pk=unused.pk).exists()
