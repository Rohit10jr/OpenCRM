"""Who serves the timeline, comments and likes (specs/ACTIVITIES.md §5 opt-in table, A-155; act-8).

The old `get_activities`, `add_comment` and `toggle_like` took the record as data; v2 serves
them on the resources the spec lists, by opt-in (`core.mixins.TimelineMixin`,
`AddCommentMixin`, `ToggleLikeMixin`, S24), each written in a ViewSet's bases and in its
PORT_MAP row. This guard keeps the set exactly the spec's: a resource that gains or loses one
fails here, and the spec's table changes with it. The assignment routes (act-10:
`AssignMixin`, `ApplyAssignmentRulesMixin`) are leads' and deals' too.
"""

from core.mixins import AddCommentMixin, SendEmailMixin, TimelineMixin, ToggleLikeMixin
from core.mixins import ApplyAssignmentRulesMixin, AssignMixin
from tests.guards.test_resource_access import _resource_viewsets

#: Spec §5: `activities/`, `comments/` on leads and deals.
LEADS_AND_DEALS = {"CRMLeadViewSet", "CRMDealViewSet"}
#: Spec §5: `toggle-like/` on the list screens with a like.
LIKED = {
    "CRMLeadViewSet", "CRMDealViewSet", "ContactViewSet", "CRMOrganizationViewSet",
    "CRMTaskViewSet", "CRMCallLogViewSet",
}


def _opted_in(mixin) -> set[str]:
    return {viewset.__name__ for viewset in _resource_viewsets(("config.urls",)) if issubclass(viewset, mixin)}


def test_leads_and_deals_alone_serve_the_timeline():
    assert _opted_in(TimelineMixin) == LEADS_AND_DEALS


def test_leads_and_deals_alone_take_a_comment():
    assert _opted_in(AddCommentMixin) == LEADS_AND_DEALS


def test_the_six_resources_with_a_like_toggle_it():
    assert _opted_in(ToggleLikeMixin) == LIKED


def test_leads_and_deals_alone_send_email():
    assert _opted_in(SendEmailMixin) == LEADS_AND_DEALS


def test_leads_and_deals_alone_take_the_assignment_routes():
    assert _opted_in(AssignMixin) == LEADS_AND_DEALS


def test_leads_and_deals_alone_apply_the_assignment_rules():
    assert _opted_in(ApplyAssignmentRulesMixin) == LEADS_AND_DEALS
