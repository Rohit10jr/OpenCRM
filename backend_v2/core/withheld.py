"""Document types deliberately withheld from resource routing."""


WITHHELD_DOCUMENT_TYPES = {
    "Version": "the timeline reads it server-side; no route",
    "ToDo": (
        "internal: assignments are created only by the document assignment services and "
        "the model and rule hooks, with their documented authorization "
        "(specs/ASSIGNMENTS.md section 4)"
    ),
    "CRM Lead": (
        "its routes come with SALES milestone 4 (specs/SALES.md §7); until then the model, its "
        "save and its row rules only"
    ),
    "Assignment Rule": (
        "its routes are ACTIVITIES' (System Manager and Administrator only); until then the "
        "engine reads it server-side (specs/ASSIGNMENTS.md section 4)"
    ),
}
