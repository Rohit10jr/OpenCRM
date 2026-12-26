"""SALES' default rows, data constants the data migration imports (CLAUDE.md rule 17).

From the old `crm_app/setup.py:67-85` (statuses), `:213-254` (sources, lost reasons); upstream
`crm/install.py`.
"""

LEAD_STATUSES = {
    "New": {"color": "gray", "type": "Open", "position": 1},
    "Contacted": {"color": "orange", "type": "Ongoing", "position": 2},
    "Nurture": {"color": "blue", "type": "Ongoing", "position": 3},
    "Qualified": {"color": "green", "type": "Won", "position": 4},
    "Converted": {"color": "teal", "type": "Won", "position": 5},
    "Unqualified": {"color": "red", "type": "Lost", "position": 6},
    "Junk": {"color": "purple", "type": "Lost", "position": 7},
}

DEAL_STATUSES = {
    "Qualification": {"color": "gray", "type": "Open", "probability": 10, "position": 1},
    "Demo/Making": {"color": "orange", "type": "Ongoing", "probability": 25, "position": 2},
    "Proposal/Quotation": {"color": "blue", "type": "Ongoing", "probability": 50, "position": 3},
    "Negotiation": {"color": "yellow", "type": "Ongoing", "probability": 70, "position": 4},
    "Ready to Close": {"color": "purple", "type": "Ongoing", "probability": 90, "position": 5},
    "Won": {"color": "green", "type": "Won", "probability": 100, "position": 6},
    "Lost": {"color": "red", "type": "Lost", "probability": 0, "position": 7},
}

LEAD_SOURCES = (
    "Email",
    "Existing Customer",
    "Reference",
    "Advertisement",
    "Cold Calling",
    "Exhibition",
    "Supplier Reference",
    "Mass Mailing",
    "Customer's Vendor",
    "Campaign",
    "Walk In",
    "Facebook",
    "Website",
    "Web Form",
)

LOST_REASONS = (
    ("Pricing", "The prospect found the pricing to be too high or not competitive."),
    ("Competition", "The prospect chose a competitor's product or service."),
    ("Budget Constraints", "The prospect did not have the budget to proceed with the purchase."),
    (
        "Missing Features",
        "The prospect felt that the product or service was missing key features they needed.",
    ),
    ("Long Sales Cycle", "The sales process took too long, leading to loss of interest."),
    ("No Decision-Maker", "The prospect was not the decision-maker and could not proceed."),
    ("Unresponsive Prospect", "The prospect did not respond to follow-ups."),
    ("Poor Fit", "The prospect was not a good fit for the product or service."),
    ("Other", ""),
)
