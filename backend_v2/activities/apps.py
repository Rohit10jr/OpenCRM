from django.apps import AppConfig


class ActivitiesConfig(AppConfig):
    name = "activities"

    def ready(self):
        # ToDo's own receivers (the `_assign` cache, the assignee's notification), and the
        # assignment engine's save hook on every eligible model, User included, as
        # `core.children.connect_cascades()` wires its own (specs/ASSIGNMENTS.md section 5);
        # Comment's (the `_comments` cache, the parent's timestamp, `docinfo_update`).
        from activities import assignment, engine, signals, todo_notifications

        assignment.connect_signals()
        todo_notifications.connect_signals()
        engine.connect_signals()
        signals.connect_signals()
