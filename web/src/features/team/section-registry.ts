/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
export const TEAM_SECTION_LABELS = {
  overview: 'Overview',
  members: 'Members & Seats',
  requests: 'Join Requests',
  keys: 'Team Keys',
  usage: 'Usage',
  billing: 'Subscription & Billing',
  settings: 'Settings',
} as const

export type TeamSectionId = keyof typeof TEAM_SECTION_LABELS
export const TEAM_DEFAULT_SECTION: TeamSectionId = 'overview'

export const TEAM_NAVIGATION: readonly {
  label: string
  sections: readonly TeamSectionId[]
}[] = [
  { label: 'Workspace home', sections: ['overview'] },
  { label: 'Team management', sections: ['members', 'requests', 'keys'] },
  { label: 'Resources & subscriptions', sections: ['usage', 'billing'] },
  { label: 'Team configuration', sections: ['settings'] },
]

export function isTeamSectionId(value: string): value is TeamSectionId {
  return Object.hasOwn(TEAM_SECTION_LABELS, value)
}
