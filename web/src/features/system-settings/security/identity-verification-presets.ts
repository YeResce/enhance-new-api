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
import type { IdentityVerificationValues } from './identity-verification-schema'

export type IdentityVerificationPreset = {
  id: string
  label: string
  values: Partial<IdentityVerificationValues>
}

// Provider presets only fill structure (endpoint, template, mapping). Secrets
// and policy stay administrator-controlled.
export const IDENTITY_VERIFICATION_PRESETS: IdentityVerificationPreset[] = [
  {
    id: 'apispace-identity-two',
    label: 'APISpace ID verification (two elements)',
    values: {
      provider_name: 'APISpace',
      endpoint:
        'https://eolink.o.apispace.com/identity-two/name_number',
      content_type: 'application/x-www-form-urlencoded',
      headers: '{}',
      body_template: 'realname={{name}}&idcard={{id_number}}',
      api_key_header: 'X-APISpace-Token',
      api_key_prefix: '',
      sign_mode: 'none',
      success_path: 'data.valid',
      success_values: 'true',
      message_path: 'data.message',
    },
  },
]
