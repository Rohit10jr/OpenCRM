from django.apps import AppConfig


class ActivitiesConfig(AppConfig):
    name = "activities"

    def ready(self):
        # ToDo's own receivers (the `_assign` cache, the assignee's notification), and the
        # assignment engine's save hook on every eligible model, User included, as
        # `core.children.connect_cascades()` wires its own (specs/ASSIGNMENTS.md section 5).
        from activities import assignment, engine, todo_notifications

        assignment.connect_signals()
        todo_notifications.connect_signals()
        engine.connect_signals()
