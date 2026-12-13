"""Reject direct manager access along request-reachable domain and core paths."""

import ast
from pathlib import Path
from tempfile import TemporaryDirectory

from django.apps import apps


BASE_DIR = Path(__file__).resolve().parents[2]

# A direct manager read is correct only where the row-rule queryset is deliberately not
# the operation being performed. Keys are (relative file, qualified function, access).
DIRECT_MANAGER_READS = {
    ("activities/mail.py", "add_attachments", "File._default_manager"): (
        "email.make copies each File named in attachments onto the new Communication, after the "
        "door asked read on the lead or deal (or a CRM role, naming no record: PE-63), as the old "
        "add_attachments (communication.py:304-345)."
    ),
    ("activities/mail.py", "outgoing_account_for", "EmailAccount._default_manager"): (
        "The Email Account already stamped on a Communication being sent, to send through it "
        "again (old communication.py:463-464); the account is never answered."
    ),
    ("activities/mail.py", "outgoing_account_for", "Communication._default_manager"): (
        "Stamps the sending account on the row by update(), not an edit, so modified stays "
        "(old communication.py:467-471)."
    ),
    ("activities/mail.py", "build_message", "Communication._default_manager"): (
        "The answered Communication's message_id for the In-Reply-To header, as the old "
        "build_message (communication.py:542-549); nothing of that row is answered."
    ),
    ("activities/mail.py", "build_message", "File._default_manager"): (
        "The File rows attached to the Communication being sent, read from disk into the "
        "message (old communication.py:568-584)."
    ),
    ("activities/mail.py", "send_communication", "Communication._default_manager"): (
        "The send's claim: the row locked, communication_date stamped by update() and released "
        "when the send raises, by the request or the worker (old communication.py:654-684)."
    ),
    ("activities/timeline.py", "_listed", "model._default_manager"): (
        "The timeline's tasks, notes and calls, each through its routed resource's own "
        "list_rule (rules_for), as the old fetch_rows went through base_queryset "
        "(activities.py:64-163); the caller already may read the lead or deal."
    ),
    ("activities/timeline.py", "get_attachments", "File._default_manager"): (
        "The File rows attached to a lead, deal, comment or email the caller may read, whole, "
        "as the old get_attachments (activities.py:53-61; spec §4)."
    ),
    ("activities/timeline.py", "_attachments_by_name", "File._default_manager"): (
        "The File rows attached to the comments and emails of a lead or deal the caller may "
        "read, in one query, as get_attachments per entry (activities.py:279, :315; Codex R-63)."
    ),
    ("activities/timeline.py", "get_linked_calls", "DynamicLink._default_manager"): (
        "Which calls a Dynamic Link row ties to the record, and what else those calls link "
        "(a note or a task), as the old get_linked_calls (activities.py:103-129); the rows "
        "themselves are never answered, only the call, note and task they name."
    ),
    ("activities/timeline.py", "_status_change_activities", "CRMStatusChangeLog._default_manager"): (
        "The status periods of a lead or deal the caller may read, as the old timeline "
        "(activities.py:224-263); a child table with no route of its own."
    ),
    ("activities/timeline.py", "_comment_activities", "Comment._default_manager"): (
        "The Comment-type rows on a lead or deal the caller may read, whole, as the old "
        "timeline reads them over the ORM (activities.py:266-283; spec §4)."
    ),
    ("activities/timeline.py", "_communication_activities", "Communication._default_manager"): (
        "The emails on a lead or deal the caller may read, whole, as the old timeline reads "
        "them over the ORM (activities.py:286-323; spec §4)."
    ),
    ("activities/comments.py", "_add_attachments", "File._default_manager"): (
        "add_comment copies each File named in attachments onto the new Comment, after the "
        "mixin asked write on the lead or deal, as the old _add_attachments (comment.py:173-197) "
        "and upstream (crm/api/comment.py:93-126)."
    ),
    ("activities/comments.py", "notify_mentions", "User._default_manager"): (
        "Whether a mentioned address is a user, to skip a mention of nobody (old comment.py:"
        "102-103); the answer is a notification, never the user row."
    ),
    ("activities/likes.py", "toggle_like", "type(document)._default_manager"): (
        "The _liked_by cache written with update(), never bumping modified, after "
        "ToggleLikeMixin asked the resource's rule for read (old client.py:648)."
    ),
    ("activities/tags.py", "_write_tags", "type(document)._default_manager"): (
        "The document's _user_tags written with update(), never bumping modified, as the old "
        "_write_tags (doc_caches.py:103-123; upstream tag.py:114, update_modified=False); no "
        "route calls it and nothing is answered."
    ),
    ("activities/attachments.py", "attach_files_to_document", "File._default_manager"): (
        "Attach-on-save, as the server inside a document's save: every File row at the URL an "
        "Attach field names, whoever owns it, to find this document's attachment or an "
        "unattached row to claim, and the claim by update() (old frappe_platform/files.py:"
        "229-245)."
    ),
    ("activities/attachments.py", "delete_attachment", "File._default_manager"): (
        "delete-attachment's queryset delete of the File rows at one URL on one document, "
        "after DeleteAttachmentMixin found the document and asked its resource's rule for "
        "write (old crm_app/api/misc.py:139-146)."
    ),
    ("activities/file_views.py", "find_file_by_url", "File._default_manager"): (
        "The private-file route's lookup: every File row at the requested URL, each then "
        "asked the File rule for read, so the bytes are served when any one row is "
        "readable (old frappe_platform/files.py:161-176, upstream utils.py:494-507)."
    ),
    ("activities/signals.py", "communication_status_for", "FCRMSettings._default_manager"): (
        "FCRM Settings' two communication-status switches, read as the server inside a "
        "Communication save (old async_signals.py:136-141)."
    ),
    ("activities/signals.py", "apply_communication_update", "Communication._default_manager"): (
        "Whether this communication is its lead's or deal's latest by creation, every row on "
        "the parent whoever wrote it, as the old get_last_doc (async_signals.py:186-191)."
    ),
    ("activities/signals.py", "apply_communication_update", "CRMCommunicationStatus._default_manager"): (
        "Whether the Open or Replied status row exists before the foreign key is set to it "
        "(old async_signals.py:193-196)."
    ),
    ("activities/signals.py", "apply_communication_update", "model._default_manager"): (
        "The column write on the lead or deal with update(): modified and communication_status, "
        "no save, no SLA engine, no modified_by (old async_signals.py:198-199)."
    ),
    ("activities/kanban_counts.py", "_grouped", "model._default_manager"): (
        "The kanban badge counts: related Communication, Comment, Task and Note rows per card, "
        "unfiltered by the caller's rules as the old get_counts (frappe_core/api/doc.py:564-598); "
        "only cards the list rule already let through are counted."
    ),
    ("activities/permissions.py", "deferring_list_rule", "model._default_manager"): (
        "The deferring list rule's subquery: each ruled parent doctype's rows narrowed by that "
        "parent's own list_rule, so a Comment whose parent is hidden or missing drops out "
        "(old attachments.py:93-117, through base_queryset)."
    ),
    ("activities/signals.py", "rebuild_comment_cache", "Comment._default_manager"): (
        "The _comments cache is rebuilt from every Comment row on the parent, whoever wrote "
        "it, inside a Comment save or delete (old doc_caches.py:48-91)."
    ),
    ("activities/signals.py", "rebuild_comment_cache", "model._default_manager"): (
        "A cache refresh with update(): writes one document's _comments without bumping "
        "modified (old doc_caches.py:88)."
    ),
    ("activities/signals.py", "timestamp_updates_enabled", "FCRMSettings._default_manager"): (
        "FCRM Settings' update_timestamp_on_new_communication switch, read as the server "
        "inside a Comment save (old async_signals.py:25-38)."
    ),
    ("activities/tasks.py", "update_modified_background", "model._default_manager"): (
        "The queued bump of a lead's or deal's modified, a bare update that stamps no user "
        "(old crm_app/tasks.py:198-216); a server job after a comment insert."
    ),
    ("activities/phone.py", "get_contact", "ContactPhone._default_manager"): (
        "Who a phone number belongs to: every contact's numbers, as the old get_contact "
        "(integrations/phone.py:130-148), for the CRM-role lookups (PE-55) and the call-log "
        "parser; the answer is one name and label, never the rows."
    ),
    ("activities/phone.py", "get_contact", "CRMContacts._default_manager"): (
        "Whether a matched contact is a deal's primary contact, as the old get_contact "
        "(phone.py:150-160); a server-side step of the number lookup."
    ),
    ("activities/phone.py", "get_contact", "CRMLead._default_manager"): (
        "Unconverted leads by mobile number, as the old get_contact (phone.py:163-175); "
        "the number lookup is upstream's and backend/'s, unnarrowed by the Lead row rule."
    ),
    ("activities/phone.py", "_user_label", "User._default_manager"): (
        "A call row's caller or receiver label: the user's full name and image, as the old "
        "parse_call_log (models/telephony.py:225-233)."
    ),
    ("activities/call_logs.py", "has_link", "DynamicLink._default_manager"): (
        "Whether the call already has this links row, for the idempotent append, after the "
        "call-log route's checks (old integrations/call_log.py:36-45)."
    ),
    ("activities/call_logs.py", "link_with_reference_doc", "DynamicLink._default_manager"): (
        "Counts the call's own links rows for the next idx, after the call-log route's "
        "checks (old integrations/call_log.py:61-66)."
    ),
    ("activities/call_logs.py", "get_links", "DynamicLink._default_manager"): (
        "The links rows of one call the caller may read, for details/ (old "
        "integrations/call_log.py:78-87); a child table has no resource of its own."
    ),
    ("activities/call_logs.py", "set_reference", "type(call_log)._default_manager"): (
        "A write-only update of the call's reference pair, unstamped, as the old "
        "set_reference (integrations/call_log.py:90-103)."
    ),
    ("activities/call_logs.py", "add_note_to_call_log", "FCRMNote._default_manager"): (
        "add-note replaces an existing note's content by a plain update, unstamped, as "
        "the old add_note_to_call_log (integrations/api.py:130-134), after the call's checks."
    ),
    (
        "accounts/authentication.py",
        "bump_token_version",
        "type(user)._default_manager",
    ): (
        "Token revocation is a write-only conditional update of the authenticated "
        "caller's own row, not a read of resource rows."
    ),
    ("accounts/directory.py", "get_users", "User._default_manager"): (
        "get_users is the CRM directory, gated by a CRM role, and reads enabled users "
        "as the old one does (crm_app/api/session.py:80-98), not through User's list rule."
    ),
    ("accounts/directory.py", "get_users", "Group.objects"): (
        "get_users reads the role names of the users it already selected, in one query."
    ),
    ("accounts/directory.py", "get_users", "CRMTelephonyAgent.objects"): (
        "get_users marks the listed users that have a telephony agent row, as the old one does "
        "(session.py:105-124); only that yes or no is answered, to a caller with a CRM role."
    ),
    ("integrations/telephony.py", "_provider_enabled", "model.objects"): (
        "Whether a provider is on: the settings row's `enabled` alone, answered as a bool to any "
        "signed-in account, as the old is_call_integration_enabled (integrations/api.py:28-47)."
    ),
    ("integrations/telephony.py", "default_calling_medium", "CRMTelephonyAgent.objects"): (
        "The caller's own agent row's default provider, keyed on the caller, as the old "
        "get_user_default_calling_medium (integrations/api.py:50-60)."
    ),
    ("integrations/telephony.py", "set_default_calling_medium", "CRMTelephonyAgent.objects"): (
        "Writes the caller's own agent row by update(), keyed on the caller, so any signed-in "
        "account sets its own preference and no other row (integrations/api.py:79-97)."
    ),
    ("integrations/exotel.py", "exotel_settings", "CRMExotelSettings.objects"): (
        "The account's credentials, used to check an event's key and to call Exotel; none of "
        "it is answered (old integrations/exotel/client.py:36-53)."
    ),
    ("integrations/exotel.py", "make_a_call", "CRMTelephonyAgent.objects"): (
        "The caller's own agent row, for the numbers they call with (old "
        "integrations/exotel/handler.py:237-243)."
    ),
    ("integrations/whatsapp.py", "conversation", "WhatsAppMessage.objects"): (
        "The messages on a lead or deal the caller was just found to read, and on the deal's "
        "lead, asked for too (old integrations/whatsapp/api.py:117-162)."
    ),
    ("integrations/facebook.py", "question_mapping", "FacebookLeadFormQuestion.objects"): (
        "Which lead field each answer on the synced form fills, for the job or for a manager's "
        "retry; a child table with no route (old integrations/facebook/sync.py:97-116)."
    ),
    ("integrations/facebook.py", "_in_crm", "CRMLead.objects"): (
        "Whether this form's lead is in the CRM already, whoever may see it; only yes or no is "
        "used (old integrations/facebook/sync.py:147-168)."
    ),
    ("integrations/facebook.py", "sync_source", "LeadSyncSource.objects"): (
        "Stamps the source being synced with update(), so modified stays (old "
        "integrations/facebook/sync.py:215-228)."
    ),
    ("integrations/facebook.py", "sync_due_sources", "User.objects"): (
        "The scheduled sync runs as Administrator, as Frappe's scheduler (PE-87)."
    ),
    ("integrations/facebook.py", "sync_due_sources", "LeadSyncSource.objects"): (
        "The enabled sources on one schedule, for the scheduled job; no request reaches it (old "
        "integrations/facebook/sync.py:344-362)."
    ),
    ("integrations/facebook.py", "store_pages", "FacebookPage.objects"): (
        "Whether a page Facebook names is stored already, in a source's create by a manager, who "
        "reads every page (old integrations/facebook/sync.py:263-289)."
    ),
    ("integrations/facebook.py", "_store_form", "FacebookLeadForm.objects"): (
        "Whether a form Facebook names is stored already, in a source's create by a manager, who "
        "reads every form (old integrations/facebook/sync.py:292-325)."
    ),
    ("integrations/calls.py", "record_call", "CRMCallLog.objects"): (
        "A provider's call, keyed on its call id: written by a checked webhook as Guest, or by "
        "the caller who placed it; no row is answered (old integrations/call_log.py:134-202)."
    ),
    ("integrations/twilio.py", "twilio_settings", "CRMTwilioSettings.objects"): (
        "The account's credentials, used to check a signature, sign a token or call Twilio; "
        "none of it is answered (old integrations/twilio/client.py:25-43)."
    ),
    ("integrations/twilio.py", "_twilio_number", "CRMTelephonyAgent.objects"): (
        "The Twilio number of the user who dials: the caller's own row, or the one the signed "
        "voice webhook names (old integrations/twilio/handler.py:263-325)."
    ),
    ("integrations/twilio.py", "number_owners", "CRMTelephonyAgent.objects"): (
        "Which agents a dialled number rings, for the signed webhook's TwiML, as the old "
        "get_twilio_number_owners (handler.py:110-136)."
    ),
    ("integrations/twilio.py", "_owner_for_caller", "CRMDeal.objects"): (
        "Whose deal the caller's number is on, to ring that agent first; only the choice among "
        "agents depends on it (old handler.py:186-206)."
    ),
    ("integrations/twilio.py", "_owner_for_caller", "CRMLead.objects"): (
        "Whose open lead the caller's number is on, to ring that agent first; only the choice "
        "among agents depends on it (old handler.py:186-206)."
    ),
    ("integrations/twilio.py", "update_call", "CRMCallLog.objects"): (
        "Whether the call a signed webhook reports on is logged (old handler.py:376-399)."
    ),
    ("integrations/twilio.py", "recording_ready", "CRMCallLog.objects"): (
        "The recording's address written by update() on the call a signed webhook names, with "
        "no stamps, as backend/ (old handler.py:402-420)."
    ),
    ("accounts/directory.py", "get_user_info", "User._default_manager"): (
        "get_user_info returns five public fields for named users, including built-in "
        "and disabled ones, as the old one does (session.py:151-155); CRM role required."
    ),
    ("accounts/user_roles.py", "_set_roles", "Group.objects"): (
        "Role names resolve to their groups after the manager-pair and role checks."
    ),
    ("accounts/user_roles.py", "_remove_roles", "Group.objects"): (
        "Role names resolve to their groups after the manager-pair and role checks."
    ),
    ("accounts/user_roles.py", "update_user_role", "User._default_manager"): (
        "The old action loads the target directly after the manager-pair check and "
        "applies no User object rule (crm_app/api/user.py:139-147; spec 4.2)."
    ),
    ("accounts/user_roles.py", "update_user_role", "CRMSalesHierarchy._default_manager"): (
        "The demotion guard reads the target's node and whether it has reports, as the "
        "old action does (user.py:164-177); the chart is readable by everyone."
    ),
    ("accounts/user_roles.py", "remove_crm_roles_from_user", "User._default_manager"): (
        "As update_user_role: a direct load after the manager-pair check (user.py:197)."
    ),
    (
        "accounts/user_roles.py",
        "remove_crm_roles_from_user",
        "CRMSalesHierarchy._default_manager",
    ): (
        "Removing CRM roles deletes the user's chart node, as the old action does "
        "(user.py:215), after the manager-pair and System Manager checks."
    ),
    ("accounts/front_door.py", "reset_password", "User._default_manager"): (
        "Forgot password runs before any request user exists; it finds the account by "
        "address and answers one sentence whatever it finds (old auth_pages.py:81)."
    ),
    ("accounts/authentication.py", "revoke_all_tokens", "OutstandingToken.objects"): (
        "Blacklists one account's own refresh tokens; its callers authorized it first: "
        "logout_all_sessions after the reset key or old password proved who it is, and "
        "the User rename after the System Manager rule (ACCOUNTS §10.4)."
    ),
    ("contacts/actions.py", "_require_contact", "Contact._default_manager"): (
        "The contact calls must tell a missing contact from a refused one only by the "
        "same 403, then apply the Contact object rule to the loaded row (old "
        "contact.py:26-41, FINDINGS 12); the list rule would turn a refusal into a 404."
    ),
    ("core/mixins/linked.py", "_clear_contact", "spec['model']._default_manager"): (
        "The `contacts` rows of a document the caller may write (checked before this is "
        "called), by parent, parenttype and parentfield: a child table has no resource of "
        "its own, and the parentfield keeps other tables' rows out (A-90 item 7)."
    ),
    ("contacts/child_rows.py", "_row_and_contact", "model._default_manager"): (
        "The row routes look the row up first, by its name and its contact, so a missing "
        "row or one of another contact is 404 before any rule (old client.py:409-411,424)."
    ),
    ("contacts/child_rows.py", "_row_and_contact", "Contact._default_manager"): (
        "The row's contact, loaded only once the row is found, so the Contact write rule "
        "can be applied to it (403 on edit, 404 on delete, old client.py:213-223,551-572)."
    ),
    ("contacts/actions.py", "create_new", "Contact._default_manager"): (
        "Locks the contact the object rule just allowed (select_for_update), so two "
        "concurrent calls cannot both take the same next idx (PE-36, A-81)."
    ),
    ("contacts/actions.py", "set_as_primary", "Contact._default_manager"): (
        "Writes the derived mirror columns and user of the contact the object rule just "
        "allowed, with update() so `modified` is not bumped (FINDINGS 67, PE-35)."
    ),
    ("dashboard/charts.py", "get_deal_status_change_counts", "CRMDealStatus._default_manager"): (
        "Reads only each deal status's position, to order the counts; the statuses are the "
        "vocabulary every CRM role reads, as the old get_deal_status_change_counts."
    ),
    ("dashboard/charts.py", "get_deal_status_change_counts", "CRMStatusChangeLog._default_manager"): (
        "Counts the status-change rows of the deals the caller's own Deal list rule and scope "
        "gave (parent__in those deals), as the old get_deal_status_change_counts."
    ),
    ("dashboard/charts.py", "get_dashboard", "CRMDashboard._default_manager"): (
        "Reads the Manager Dashboard's layout for a caller the dashboard's role check let in "
        "(PE-60), as the old get_dashboard; the figures in each tile go through the caller's "
        "own Lead and Deal rules."
    ),
    ("dashboard/services.py", "reset_to_default", "CRMDashboard._default_manager"): (
        "Answers the Manager Dashboard's layout after the reset, for a System Manager or "
        "Administrator (PE-60), as the old reset_to_default."
    ),
    ("dashboard/services.py", "_scoped", "model._default_manager"): (
        "Every chart's Lead or Deal queryset: filtered by the caller's own list rule "
        "(sales.permissions.list_rule, as the resource's), then the scope, as the old "
        "base_queryset (specs/DASHBOARD.md 3.3)."
    ),
    ("dashboard/services.py", "base_currency_symbol", "FCRMSettings._default_manager"): (
        "Reads only the dashboard currency's code for the card prefix, which every caller of "
        "the dashboard sees, as the old get_base_currency_symbol."
    ),
    ("dashboard/services.py", "base_currency_symbol", "Currency._default_manager"): (
        "Reads only that currency's symbol for the card prefix, after the dashboard's role "
        "check (a CRM role, PE-60), as the old get_base_currency_symbol."
    ),
    ("notifications/services.py", "get_notifications", "User._default_manager"): (
        "The bell shows each sender's full name whoever may read that User row, as "
        "upstream's frappe.get_value and the old bell (api/notifications.py:70-73); it "
        "reads two columns of the senders of the caller's own notifications only."
    ),
    ("activities/assignment.py", "_remember_previous", "sender._default_manager"): (
        "ToDo's pre_save reads the stored row's reference and status, so a repointed ToDo "
        "clears the old document's cache and the side effects see the old status (old "
        "assignment.py:99-115, async_signals.py:232-239). ToDo has no route."
    ),
    ("activities/assignment.py", "assign_to_user", "ToDo._default_manager"): (
        "The duplicate check must see every Open ToDo of that user on the document, "
        "whoever wrote it (old assignment.py:183-192). ToDo has no route."
    ),
    ("activities/assignment.py", "cancel_assignment", "_todo_model()._default_manager"): (
        "Cancels every ToDo of the named users on a document whose write the caller was "
        "authorized for (old assignment.py:235-249). ToDo has no route."
    ),
    ("activities/assignment.py", "get_assigned_users", "_todo_model()._default_manager"): (
        "Who is assigned is read from ToDo, never from the _assign cache, for display and "
        "for the hierarchy rule (old assignment.py:129-149). ToDo has no route."
    ),
    ("activities/assignment.py", "rebuild_assign_cache", "model._default_manager"): (
        "A cache refresh with update(): writes one document's _assign from its ToDo rows "
        "without bumping modified (old assignment.py:252-264)."
    ),
    # Converting a lead (old crm_app/conversion.py; upstream crm_lead.py:203-510): the route
    # has checked write on the lead; the conversion then reads and writes as the server,
    # in one transaction, as upstream's db_set and ignore_permissions do.
    # The deal's contacts panel (old api/deal.py:23-120): the deal named in the path is read
    # so a missing one answers upstream's refusal sentence, then the write rule is asked.
    ("sales/deal_contacts.py", "deal_for_write", "CRMDeal._default_manager"): (
        "The deal named in the path; missing or refused, the same 403 with upstream's sentence."
    ),
    ("sales/deal_contacts.py", "get_deal_contacts", "CRMContacts._default_manager"): (
        "The rows of a deal the caller may read (the record route's check came first)."
    ),
    ("sales/deal_contacts.py", "get_deal_contacts", "Contact._default_manager"): (
        "Each row's contact, flattened to the panel's six keys, as upstream (crm_deal/api.py)."
    ),
    # PE-51: a contact's save copies its email and mobile onto its primary deals (upstream
    # crm/api/contact.py:9-26), as the server, by update().
    ("sales/signals.py", "on_contact_save", "CRMContacts._default_manager"): (
        "The deals on which the saved contact is the primary row."
    ),
    ("sales/signals.py", "on_contact_save", "CRMDeal._default_manager"): (
        "Those deals' email and mobile set by update(), as upstream's db.set_value."
    ),
    # SALES milestone 9 (old api/deal.py:126-241, api/onboarding.py, api/contact.py:29-60).
    ("sales/services.py", "_contact_exists", "ContactEmail._default_manager"): (
        "A contact already holding the modal's email, reused rather than duplicated (crm_deal.py:415-425)."
    ),
    ("sales/services.py", "_contact_exists", "ContactPhone._default_manager"): (
        "A contact already holding the modal's mobile number, reused (crm_deal.py:415-425)."
    ),
    ("sales/services.py", "_create_organization", "CRMOrganization._default_manager"): (
        "An organization of the modal's organization_name, reused rather than duplicated (:391-412)."
    ),
    ("sales/services.py", "linked_deals", "Contact._default_manager"): (
        "The contact named in the path; missing or unreadable answers 'Not permitted' (contact.py:26-41)."
    ),
    ("sales/services.py", "linked_deals", "CRMContacts._default_manager"): (
        "The deals naming the contact; read then through the caller's Deal row rule."
    ),
    ("sales/views.py", "_rows_for", "model._default_manager"): (
        "The Lead or Deal list narrowed by its row rule, for onboarding and a contact's deals."
    ),
    ("sales/views.py", "CRMLeadViewSet.convert_to_deal", "CRMLead._default_manager"): (
        "The lead named in the path, so a missing one answers the old 404 sentence before the "
        "write check answers the old 403 one (api/lead.py:63-67)."
    ),
    ("sales/conversion.py", "contact_exists", "ContactEmail._default_manager"): (
        "A Contact Email row holding the lead's email, to reuse that contact (crm_lead.py:278-301)."
    ),
    ("sales/conversion.py", "contact_exists", "ContactPhone._default_manager"): (
        "A Contact Phone row holding the lead's phone or mobile, to reuse that contact (:278-301)."
    ),
    ("sales/conversion.py", "convert_to_deal", "CRMCommunicationStatus._default_manager"): (
        "Whether the Replied communication status exists, before the lead is moved to it (:489-510)."
    ),
    ("sales/conversion.py", "convert_to_deal", "CRMLead._default_manager"): (
        "The lead marked converted by update(), upstream's db_set: no validation, no log row."
    ),
    ("sales/conversion.py", "convert_to_deal", "CRMLeadStatus._default_manager"): (
        "Whether the Qualified lead status exists, before the lead is moved to it (:489-510)."
    ),
    ("sales/conversion.py", "create_organization", "CRMLead._default_manager"): (
        "The resolved organization recorded on the lead by update(), upstream's db_set (:240-262)."
    ),
    ("sales/conversion.py", "create_organization", "CRMOrganization._default_manager"): (
        "An organization of the lead's organization name, reused rather than duplicated (:240-262)."
    ),
    ("sales/conversion.py", "update_lead_contact", "CRMLead._default_manager"): (
        "The matched contact's details copied onto the lead by update(), upstream's set_value."
    ),
    ("sales/conversion.py", "update_lead_contact", "Contact._default_manager"): (
        "The matched contact itself, whose details are copied onto the lead (crm_lead.py:264-276)."
    ),
    # The exchange rate a CRM Organization or CRM Deal save sets (A-85 F9; upstream
    # crm_deal.py:273-280, crm_organization.py:34-41), read as the server during the save.
    ("configuration/exchange_rate.py", "ExchangeRateMixin.update_exchange_rate", "FCRMSettings._default_manager"): (
        "The FCRM Settings currency the record's rate is computed against (USD when none)."
    ),
    ("configuration/exchange_rate.py", "ExchangeRateMixin._currency_changed", "type(self)._default_manager"): (
        "The record's own stored currency, to see whether this save changes it (has_value_changed)."
    ),
    # The Lead/Deal row rules (old permissions/org_hierarchy.py) are the rule itself: they
    # build the queryset filter, so they read the hierarchy and ToDo directly.
    ("sales/permissions.py", "_assigned", "ToDo._default_manager"): (
        "The records assigned to the users, Cancelled excluded (old org_hierarchy.py:123-143)."
    ),
    ("sales/permissions.py", "_hierarchy_bounds", "CRMSalesHierarchy._default_manager"): (
        "The caller's own nodes' lft/rgt bounds in the sales hierarchy (old :81-115)."
    ),
    ("sales/permissions.py", "_hierarchy_enabled", "FCRMSettings._default_manager"): (
        "FCRM Settings' enable_sales_hierarchy flag, read by the rule (old :45-55)."
    ),
    ("sales/permissions.py", "_in_hierarchy", "CRMSalesHierarchy._default_manager"): (
        "Whether the caller has a CRM Sales Hierarchy row at all (old org_hierarchy.py:66-75)."
    ),
    ("sales/permissions.py", "_team_members", "CRMSalesHierarchy._default_manager"): (
        "The users inside the caller's subtrees, as a subquery of the list rule (old :81-115)."
    ),
    ("sales/permissions.py", "has_object_rule", "type(document)._default_manager"): (
        "The list rule re-run on the one document, so list and object answers agree (old :226-231)."
    ),
    ("sales/signals.py", "_set_owner", "model._default_manager"): (
        "A ToDo write moves the Lead or Deal owner with a bare update, no save (old async_signals.py:246-252)."
    ),
    # The SLA engine (old crm_app/sla.py) runs inside a Lead or Deal save, as the server:
    # the agreements' manager rule limits their routes, never the engine (specs/SLA.md §4).
    ("sla/engine.py", "get_sla", "CRMServiceLevelAgreement._default_manager"): (
        "The enabled agreements for the record's doctype and today's date (old sla.py:22-59), "
        "whoever saves the record."
    ),
    ("sla/engine.py", "SLAEngine._communication_status_changed", "type(doc)._default_manager"): (
        "The record's stored communication status, to see whether this save changes it "
        "(old sla.py:118-128)."
    ),
    ("sla/engine.py", "SLAEngine.rolling_responses", "CRMRollingResponseTime._default_manager"): (
        "The record's own rolling-response rows, child rows of the record being saved "
        "(old sla.py:154-161)."
    ),
    ("activities/assignment_rules.py", "rules_summary", "AssignmentRule._default_manager"): (
        "The rules on CRM Lead or CRM Deal for the settings screen, after the route asked a CRM "
        "role (PE-55); the old get_assignment_rules_list read them whole (assignment_rule.py:16-29, "
        "UPSTREAM_BUGS 55)."
    ),
    ("activities/assignment_rules.py", "rules_summary", "AssignmentRuleUser._default_manager"): (
        "Whether a rule has any user row, as an Exists subquery; no user row is answered "
        "(old assignment_rule.py:24-27)."
    ),
    ("activities/assignment_rules.py", "duplicate_rule", "AssignmentRule._default_manager"): (
        "The copy's last_user and current_index written by update() and the copy read back, "
        "after the resource's rule allowed create (old assignment_rule.py:57-65)."
    ),
    # The assignment engine (old crm_app/assignment_rules.py) runs inside a document's
    # save, as the server, with no request queryset; Assignment Rule and ToDo have no
    # route. Each read below is the old engine's own.
    ("activities/engine.py", "_rule_names", "AssignmentRule._default_manager"): (
        "The cached list of a doctype's enabled rules by priority (old :72-86)."
    ),
    ("activities/engine.py", "_due_rule_names", "AssignmentRule._default_manager"): (
        "The cached list of a doctype's enabled due-date rules (old :89-104)."
    ),
    ("activities/engine.py", "_remember_rule_doctype", "sender._default_manager"): (
        "A rule's stored document_type before its write, so the cache of the old doctype "
        "is invalidated too (old :118-126)."
    ),
    ("activities/engine.py", "get_assignments", "ToDo._default_manager"): (
        "The document's current assignments, every ToDo but Cancelled, five at most "
        "(old :163-171)."
    ),
    ("activities/engine.py", "_todos", "_models()[2]._default_manager"): (
        "The document's ToDos the rule cancels, closes or reopens (old :187-213)."
    ),
    ("activities/engine.py", "_load_balancing_user", "ToDo._default_manager"): (
        "Counts every user's Open ToDos for the doctype, whoever wrote them (old :228-243)."
    ),
    ("activities/engine.py", "_user_exists", "User._default_manager"): (
        "Whether a chosen assignee is a real user (old :246-250, :295)."
    ),
    ("activities/engine.py", "_weighted_user", "AssignmentRule._default_manager"): (
        "Locks the rule (select_for_update) and advances current_index (old :253-276)."
    ),
    ("activities/engine.py", "_weighted_user", "AssignmentRuleUser._default_manager"): (
        "The rule's weighted users in idx order (old :257-262)."
    ),
    ("activities/engine.py", "do_assignment", "AssignmentRule._default_manager"): (
        "Records last_user by update(), Frappe's db_set (old :309-311)."
    ),
    ("activities/engine.py", "apply", "AssignmentRule._default_manager"): (
        "Loads the cached rules by name (old :335)."
    ),
    ("activities/engine.py", "_remember_due_values", "AssignmentRule._default_manager"): (
        "The fields the doctype's due-date rules name (old :400-404)."
    ),
    ("activities/engine.py", "_remember_due_values", "sender._default_manager"): (
        "The saving document's stored due-date values before its write (old :405-410)."
    ),
    ("activities/engine.py", "update_due_date", "AssignmentRule._default_manager"): (
        "The doctype's enabled due-date rules, to move their ToDos (old :419)."
    ),
    ("activities/engine.py", "update_due_date", "ToDo._default_manager"): (
        "The rule's Open ToDos on the document, which follow its due date (old :429-436)."
    ),
    ("activities/todo_notifications.py", "_full_name", "User._default_manager"): (
        "The notification names the acting user by full name whoever may list that User "
        "row (old async_signals.py:255-263)."
    ),
    ("activities/todo_notifications.py", "notify_assigned_user", "model._default_manager"): (
        "The assignee's notification needs the referenced Lead, Deal or Task for its text "
        "and redirect; a missing one notifies nobody (old async_signals.py:341-354)."
    ),
    ("notifications/consumers.py", "_may_read", "model._default_manager"): (
        "The socket has no request to build a ViewSet queryset from: it applies the "
        "routed resource's own list_rule and then its has_object_rule('read') to the one "
        "named document, as the old consumer did (consumers.py:80-105)."
    ),
    ("notifications/services.py", "notify_user", "CRMNotification._default_manager"): (
        "The server's own door (not a route): the duplicate check must see every "
        "notification with the same values, whoever's, as upstream's frappe.db.exists "
        "(crm_notification.py:notify_user; old async_signals.py:336)."
    ),
    ("accounts/rename.py", "name_taken", "User._default_manager"): (
        "The rename's taken check must see every account, the built-ins and those the "
        "User list rule hides, case-insensitively (ACCOUNTS §10.2 row 6)."
    ),
    ("accounts/rename.py", "on_user_renamed", "User._default_manager"): (
        "Inside the authorized rename's transaction: one update of the renamed row "
        "itself, then that row for the token revocation (ACCOUNTS §10.3-10.4)."
    ),
    ("accounts/password_reset.py", "issue_key", "User._default_manager"): (
        "A write-only update of one account's reset-key columns from a guest endpoint."
    ),
    ("accounts/password_reset.py", "resolve_key", "User._default_manager"): (
        "Finds the account a reset key belongs to: the key is the credential, not a row rule."
    ),
    ("accounts/password_reset.py", "consume_key", "User._default_manager"): (
        "A conditional write-only update clearing one account's reset key."
    ),
    ("accounts/invitations.py", "invite_by_email", "User._default_manager"): (
        "invite_by_email finds which addresses already belong to members, after the "
        "manager-pair and role checks (old misc.py:103-105)."
    ),
    ("accounts/invitations.py", "invite_by_email", "CRMInvitation._default_manager"): (
        "invite_by_email finds invitations of any status for the addresses, after the "
        "manager-pair and role checks (old misc.py:106-110)."
    ),
    ("accounts/invitations.py", "accept_invitation", "CRMInvitation._default_manager"): (
        "A guest redeems by key: the key is the credential, not a row rule "
        "(old auth_pages.py:346)."
    ),
    ("accounts/invitations.py", "accept_invitation", "User._default_manager"): (
        "Loads the account the redeemed invitation names, to mint its key or tokens."
    ),
    ("accounts/invitations.py", "_accept", "CRMInvitation._default_manager"): (
        "The conditional claim: a write-only update of the one invitation being redeemed."
    ),
    ("accounts/invitations.py", "_accept", "Group.objects"): (
        "Resolves the invitation's role and its implied roles to groups."
    ),
    ("accounts/invitations.py", "_create_user_if_not_exists", "User._default_manager"): (
        "Accepting reuses an existing account by the invited address (auth_pages.py:419)."
    ),
    ("accounts/tasks.py", "send_invitation_email", "CRMInvitation._default_manager"): (
        "A queued job without a request user: reads the one invitation it was given and "
        "stamps its send time."
    ),
    ("accounts/tasks.py", "expire_invitations", "CRMInvitation._default_manager"): (
        "The scheduled sweep: a write-only status update of stale pending invitations."
    ),
    ("accounts/tasks.py", "flush_expired_tokens", "OutstandingToken.objects"): (
        "The scheduled count of already-expired tokens before SimpleJWT flushes them."
    ),
    (
        "configuration/views.py",
        "OnboardingStatusView.post",
        "type(request.user)._default_manager",
    ): (
        "A write-only update of the authenticated caller's own onboarding column, as "
        "the old update does (crm_app/api/onboarding.py:84), timestamps untouched."
    ),
    ("configuration/mail.py", "saved_outgoing_account", "EmailAccount._default_manager"): (
        "The server-side choice of which saved account carries a message, for core.mail; "
        "no caller sees the row, as the old find_outgoing_account (communication.py:400-440)."
    ),
    ("configuration/mail.py", "default_signature", "EmailAccount._default_manager"): (
        "The signature fallback reads one column of the default outgoing account for the "
        "caller's own signature, as the old get_user_signature (misc.py:62-67)."
    ),
    ("accounts/services.py", "login", "get_user_model()._default_manager"): (
        "Authentication must locate the account before a request user exists; lockout "
        "and password verification protect this lookup."
    ),
    ("accounts/services.py", "refresh_token", "get_user_model()._default_manager"): (
        "Refresh validates the token subject and revocation counter, not a resource row."
    ),
    ("core/views.py", "DocumentViewSet.get_queryset", "self.document_model.objects"): (
        "This is the one list entry point and applies list_rule immediately afterward."
    ),
    (
        "core/views.py",
        "SingletonViewSet._singleton",
        "self.document_model._default_manager",
    ): (
        "Singleton lookup deliberately starts unnarrowed and then applies its object rule."
    ),
    (
        "core/views.py",
        "SingletonViewSet.value",
        "self.document_model._default_manager",
    ): (
        "The scalar singleton lookup applies the read object rule before returning a value."
    ),
    ("core/tasks.py", "clear_old_versions", "Version.objects"): (
        "Retention housekeeping is a scheduled job without a request user and deletes "
        "only expired saved-view history."
    ),
    ("core/data_import/importer.py", "_link_exists", "model._default_manager"): (
        "Whether an imported Link value names a record, as the old importer's unfiltered "
        "check (backend/crm_app/data_import/importer.py:106-111): it answers existence "
        "only, as a warning or none, never a row, and only a System Manager or "
        "Administrator reaches the parser (specs/DATA_IMPORT.md §3.4, A-200)."
    ),
    ("core/data_import/services.py", "get_data_import", "DataImport._default_manager"): (
        "The old method routes' own lookup (backend/crm_app/api/data_import.py:77-82): "
        "404 when the import is missing, then the System Manager or Administrator check "
        "before anything of the record is used (specs/DATA_IMPORT.md §3.5)."
    ),
    ("core/data_import/services.py", "preview", "DataImportLog._default_manager"): (
        "The withheld log of an import the caller was already authorized to read: its "
        "first ten row indexes and outcomes for the preview (old documents.py:68-80)."
    ),
    ("core/data_import/exporter.py", "rule_queryset", "model._default_manager"): (
        "The template's rows: the importable doctype's manager, narrowed at once by its "
        "routed resource's own list_rule for the requesting importer, then read through "
        "fetch_rows with that resource's field lists, as its list route reads them."
    ),
    ("core/data_import/services.py", "get_logs", "DataImportLog._default_manager"): (
        "The withheld log of an import the caller was already authorized to read through "
        "get_data_import (old get_import_logs, run.py:33-38)."
    ),
    ("core/data_import/services.py", "claim", "DataImport._default_manager"): (
        "The one conditional UPDATE that claims an import, after start/ checked the "
        "importer's write (old run.py:41-51); it returns no row."
    ),
    ("core/data_import/services.py", "release", "DataImport._default_manager"): (
        "Clears the job's own claim on the import it claimed (old run.py:54-58)."
    ),
    ("core/data_import/services.py", "run_task", "DataImport._default_manager"): (
        "The worker loads the import it was queued for, before its claim and user checks "
        "(specs/DATA_IMPORT.md §5 states 2-3); a job has no request user."
    ),
    ("core/data_import/services.py", "run_task", "get_user_model()._default_manager"): (
        "The worker re-resolves its requester by name and refuses a gone or disabled one "
        "(PE-6), as core.tasks does for every queued job."
    ),
    ("core/data_import/services.py", "_reload", "DataImport._default_manager"): (
        "The worker re-reads the import it owns to record Timed Out or Error after a failed run."
    ),
    ("core/data_import/services.py", "_set_status_unstamped", "DataImport._default_manager"): (
        "The worker records Error on the import it owns when its requester is gone or "
        "disabled, with no user to stamp (specs/DATA_IMPORT.md §5 state 4)."
    ),
    ("core/data_import/services.py", "run_import", "DataImportLog._default_manager"): (
        "The job reads and prunes its own import's log to skip imported rows and set the "
        "final status (old run.py:112-128, :174-189)."
    ),
    ("core/data_import/validation.py", "validate_data_import", "type(instance)._default_manager"): (
        "The stored import_file of the import being saved, to clear the template options "
        "when the file changes (old validation.py:28-37); the save itself was authorized."
    ),
    ("core/mixins/bulk_delete.py", "existing_names", "model._default_manager"): (
        "Only which sent names exist, to drop the missing ones (and count the batch "
        "for the queue threshold); every existing item is then authorized on its own "
        "(PE-40)."
    ),
    (
        "core/mixins/bulk_delete.py",
        "perform_bulk_delete",
        "model._default_manager",
    ): (
        "Loads the sent items and which of them the list rule shows, then authorizes "
        "each through may_delete before its own transaction (PE-40, DECISIONS 69)."
    ),
    ("core/mixins/bulk_delete.py", "_delete_one", "model._default_manager"): (
        "The one item already authorized by perform_bulk_delete: its link checks and "
        "its delete, inside that item's own transaction."
    ),
    ("core/mixins/linked.py", "linked_documents", "model._default_manager"): (
        "The batched link scan starts at each source manager, then immediately applies "
        "that source model's independently callable list rule."
    ),
    ("core/mixins/linked.py", "linked_documents", "parent_model._default_manager"): (
        "Polymorphic child rows require a batched parent lookup before the actual "
        "parent's object-read rule can be applied."
    ),
    (
        "core/mixins/linked.py",
        "LinkedDocumentsMixin.linked_documents",
        "model._default_manager",
    ): (
        "Unlink intentionally loads each named item directly so a write-object-rule "
        "refusal can be skipped silently instead of becoming list invisibility."
    ),
    ("core/mixins/linked.py", "_clear_reference", "type(instance)._default_manager"): (
        "Unlink clears reference pairs with a plain update to avoid modified stamps "
        "and Version rows, matching the old endpoint."
    ),
    ("core/mixins/linked.py", "_clear_link_fields", "type(instance)._default_manager"): (
        "Unlink clears direct foreign keys with a plain update to avoid modified stamps "
        "and Version rows, matching the old endpoint."
    ),
    ("core/mixins/linked.py", "_clear_contact", "type(instance)._default_manager"): (
        "The contact-specific unlink path clears its direct field with a plain update, "
        "matching the old endpoint's unstamped write."
    ),
    ("configuration/list_engine.py", "kanban_link_columns", "target._default_manager"): (
        "A kanban's columns are its column field's link target's names, read through that "
        "target's own list rule (old doc.py:432-448); a target no resource serves gives none."
    ),
    ("configuration/view_settings.py", "kanban_link_columns", "model._default_manager"): (
        "A saved kanban's columns are a link target's names, read through that target's "
        "own list rule (old view_settings.py:91-100); a target no resource serves gives none."
    ),
    ("core/mixins/rename.py", "RenameMixin.rename", "self.document_model._default_manager"): (
        "Rename must distinguish a missing row from one excluded by its list rule, then "
        "apply the resource's object-write rule to the directly loaded document."
    ),
    ("core/mixins/rename.py", "RenameMixin.name_taken", "self.document_model._default_manager"): (
        "The taken check (moved out of rename into its hook) must see every row, list "
        "rule or not, as upstream's validate_rename does: a hidden row still holds the name."
    ),
    ("core/rename.py", "repoint_json_name_lists", "other_model._default_manager"): (
        "A user rename rewrites the old name in every _assign/_liked_by list, schema-wide "
        "and write-only, after the User resource has authorized the rename (ACCOUNTS §10.6)."
    ),
    ("core/rename.py", "_repoint_foreign_keys", "relation.related_model._default_manager"): (
        "Rename performs schema-wide write-only foreign-key updates after the target "
        "resource has already authorized the operation."
    ),
    ("core/rename.py", "_repoint_child_parents", "spec['model']._default_manager"): (
        "Rename performs write-only updates of declared polymorphic child parents so "
        "the original row's cleanup hook cannot delete them."
    ),
    ("core/rename.py", "_repoint_dynamic_links", "other_model._default_manager"): (
        "Rename performs write-only updates of every declared doctype/name pair; these "
        "are references being preserved, not resource rows being disclosed."
    ),
    ("core/rename.py", "_repoint_text_links", "other_model._default_manager"): (
        "Rename (PE-5) performs write-only updates of every declared plain-text Link "
        "column holding the old name; references being preserved, nothing disclosed."
    ),
    ("core/rename.py", "rename_document", "model._default_manager"): (
        "The authorized rename locks and copies the original through its manager, then "
        "deletes the old key and restores parked unique values in one transaction."
    ),
}


class _ManagerReadVisitor(ast.NodeVisitor):
    def __init__(self, relative_path):
        self.relative_path = relative_path
        self.scope = []
        self.found = set()

    def visit_ClassDef(self, node):
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()

    def visit_FunctionDef(self, node):
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()

    visit_AsyncFunctionDef = visit_FunctionDef

    def visit_Attribute(self, node):
        if node.attr in {"objects", "_default_manager"}:
            self.found.add(
                (self.relative_path, ".".join(self.scope), ast.unparse(node))
            )
        self.generic_visit(node)


def _source_files():
    excluded_directories = {"migrations", "models", "tests", "management"}
    excluded_names = {"models.py", "admin.py", "apps.py", "dev_data.py"}
    # Operator paths called only by restore_defaults (CONFIGURATION §10.3), never by a
    # request; by path, so another app's restore.py is still scanned (A-78 finding 8).
    excluded_paths = {
        "configuration/restore.py", "contacts/restore.py", "dashboard/restore.py",
        "integrations/restore.py",
    }

    def is_excluded(path, root):
        relative = path.relative_to(root)
        app_relative = path.relative_to(root.parent).as_posix()
        return (
            path.name in excluded_names
            or app_relative in excluded_paths
            or any(part in excluded_directories for part in relative.parts[:-1])
        )

    def defines_routed_handler(path):
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in tree.body:
            if isinstance(node, ast.ClassDef) and any(
                ast.unparse(base).endswith(("ViewSet", "APIView", "View"))
                for base in node.bases
            ):
                return True
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                for decorator in node.decorator_list:
                    target = (
                        decorator.func
                        if isinstance(decorator, ast.Call)
                        else decorator
                    )
                    name = ast.unparse(target)
                    if name == "api_view" or name.endswith(".api_view"):
                        return True
        return False

    files = set()
    for config in apps.get_app_configs():
        root = Path(config.path)
        if root.parent != BASE_DIR:
            continue
        candidates = {
            path
            for path in root.rglob("*.py")
            if not is_excluded(path, root)
        }
        if root.name != "core":
            files.update(candidates)
            continue

        files.update(
            path
            for path in candidates
            if path.relative_to(root).as_posix()
            in {"views.py", "viewsets.py", "tasks.py", "rename.py"}
            or path.relative_to(root).parts[0] in {"mixins", "data_import"}
            or defines_routed_handler(path)
        )
    return sorted(files)


def _manager_reads():
    found = set()
    for path in _source_files():
        relative = path.relative_to(BASE_DIR).as_posix()
        visitor = _ManagerReadVisitor(relative)
        visitor.visit(ast.parse(path.read_text(encoding="utf-8"), filename=str(path)))
        found.update(visitor.found)
    return found


def test_views_and_services_have_no_unreviewed_direct_manager_reads():
    actual = _manager_reads()
    unexpected = sorted(actual - set(DIRECT_MANAGER_READS))
    stale = sorted(set(DIRECT_MANAGER_READS) - actual)
    assert not unexpected, (
        "Direct manager reads bypass the resource queryset; use the ViewSet queryset or "
        f"record a narrow reviewed exception: {unexpected}"
    )
    assert not stale, f"Stale direct-manager allowlist entries: {stale}"


def test_each_direct_manager_read_has_a_real_reason():
    assert all(len(reason.strip()) > 40 for reason in DIRECT_MANAGER_READS.values())


def test_source_files_follow_request_reachable_paths(monkeypatch):
    with TemporaryDirectory(dir=BASE_DIR) as temporary_directory:
        temporary_root = Path(temporary_directory)
        domain = temporary_root / "sales"
        core = temporary_root / "core"
        domain.mkdir()
        core.mkdir()
        (domain / "selectors.py").write_text("SELECTOR = True\n", encoding="utf-8")
        (domain / "dev_data.py").write_text("DEV_DATA = True\n", encoding="utf-8")
        (core / "imports.py").write_text(
            "class ImportViewSet(ModelViewSet):\n    pass\n",
            encoding="utf-8",
        )
        (core / "query.py").write_text("QUERY = True\n", encoding="utf-8")

        app_configs = [
            type("AppConfig", (), {"path": str(domain)})(),
            type("AppConfig", (), {"path": str(core)})(),
        ]
        monkeypatch.setitem(globals(), "BASE_DIR", temporary_root)
        monkeypatch.setattr(apps, "get_app_configs", lambda: app_configs)

        relative_paths = {
            path.relative_to(temporary_root).as_posix() for path in _source_files()
        }

        assert relative_paths == {"core/imports.py", "sales/selectors.py"}
