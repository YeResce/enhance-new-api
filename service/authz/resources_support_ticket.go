package authz

const (
	ResourceSupportTicket = "support_ticket"
	ActionTicketRead      = "read"
	ActionTicketOperate   = "operate"
	ActionTicketWrite     = "write"
)

var (
	SupportTicketRead    = Permission{Resource: ResourceSupportTicket, Action: ActionTicketRead}
	SupportTicketOperate = Permission{Resource: ResourceSupportTicket, Action: ActionTicketOperate}
	SupportTicketWrite   = Permission{Resource: ResourceSupportTicket, Action: ActionTicketWrite}
)

func init() {
	RegisterResource(ResourceDefinition{
		Resource: ResourceSupportTicket,
		LabelKey: "Support Tickets",
		Actions: []ActionDefinition{
			{
				Action:         ActionTicketRead,
				LabelKey:       "Read support tickets",
				DescriptionKey: "View ticket lists and public conversations.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
			{
				Action:         ActionTicketOperate,
				LabelKey:       "Manage support tickets",
				DescriptionKey: "Reply to tickets, add internal notes, assign administrators, and update ticket status and priority.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
			{
				Action:         ActionTicketWrite,
				LabelKey:       "Manage support ticket templates",
				DescriptionKey: "Create, edit, and delete shared quick reply templates.",
				DefaultRoles:   []string{BuiltInRoleAdmin},
			},
		},
	})
}
