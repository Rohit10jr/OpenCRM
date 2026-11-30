from django.apps import AppConfig


class ActivitiesConfig(AppConfig):
    name = "activities"

    def ready(self):
        # ToDo's own receivers: the `_assign` cache and the assignee's notification
        # (specs/ASSIGNMENTS.md section 5). The engine's save hook joins them in milestone 3.
        from activities import assignment, todo_notifications

        assignment.connect_signals()
        todo_notifications.connect_signals()
