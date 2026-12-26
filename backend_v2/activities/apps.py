from django.apps import AppConfig


class ActivitiesConfig(AppConfig):
    name = "activities"

    def ready(self):
        # ToDo's own receivers (the `_assign` cache, the assignee's notification), and the
        # assignment engine's save hook on every eligible model, User included, as
        # `core.children.connect_cascades()` wires its own (specs/ASSIGNMENTS.md section 5);
        # Comment's and Communication's (the `_comments` cache, the parent's timestamp and
        # communication status, `docinfo_update`); and the kanban counts' system check.
        from activities import assignment, engine, kanban_counts, signals, todo_notifications  # noqa: F401

        assignment.connect_signals()
        todo_notifications.connect_signals()
        engine.connect_signals()
        signals.connect_signals()
