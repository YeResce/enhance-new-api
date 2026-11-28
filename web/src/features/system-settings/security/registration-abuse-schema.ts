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
import i18next from 'i18next'
import { z } from 'zod'

const integer = z.coerce
  .number({ error: () => i18next.t('Invalid parameters') })
  .int({ error: () => i18next.t('Invalid parameters') })
  .min(1, { error: () => i18next.t('Invalid parameters') })
  .max(1000000, { error: () => i18next.t('Invalid parameters') })
export const registrationAbuseSchema = z.object({
  enabled: z.boolean(),
  rate_limit_enabled: z.boolean(),
  ip_hourly: integer,
  ip_daily: integer,
  subnet_hourly: integer,
  device_daily: integer,
  domain_hourly: integer,
  honeypot_enabled: z.boolean(),
  honeypot_mode: z.enum(['reject', 'score']),
  disposable_email_enabled: z.boolean(),
  disposable_domains: z
    .string()
    .max(32768, { error: () => i18next.t('Invalid parameters') }),
  normalize_email_aliases: z.boolean(),
  risk_enabled: z.boolean(),
  medium_threshold: integer.max(100, {
    error: () => i18next.t('Invalid parameters'),
  }),
  high_threshold: integer.max(100, {
    error: () => i18next.t('Invalid parameters'),
  }),
  minimum_verification_seconds: z.coerce
    .number({ error: () => i18next.t('Invalid parameters') })
    .int({ error: () => i18next.t('Invalid parameters') })
    .min(0, { error: () => i18next.t('Invalid parameters') })
    .max(600, { error: () => i18next.t('Invalid parameters') }),
  subnet_risk_count: integer,
  blacklist_enabled: z.boolean(),
  candidate_hits: integer,
  alert_enabled: z.boolean(),
  alert_threshold: integer,
  alert_window_minutes: integer.max(1440, {
    error: () => i18next.t('Invalid parameters'),
  }),
  retention_days: integer.max(3650, {
    error: () => i18next.t('Invalid parameters'),
  }),
})
export type RegistrationAbuseValues = z.output<typeof registrationAbuseSchema>
export type RegistrationAbuseOptions = {
  [
    K in keyof RegistrationAbuseValues as `registration_abuse_setting.${K}`
  ]: RegistrationAbuseValues[K]
}
export const registrationAbuseDefaults: RegistrationAbuseOptions = {
  'registration_abuse_setting.enabled': true,
  'registration_abuse_setting.rate_limit_enabled': true,
  'registration_abuse_setting.ip_hourly': 20,
  'registration_abuse_setting.ip_daily': 50,
  'registration_abuse_setting.subnet_hourly': 100,
  'registration_abuse_setting.device_daily': 3,
  'registration_abuse_setting.domain_hourly': 200,
  'registration_abuse_setting.honeypot_enabled': true,
  'registration_abuse_setting.honeypot_mode': 'reject',
  'registration_abuse_setting.disposable_email_enabled': true,
  'registration_abuse_setting.disposable_domains':
    'mailinator.com,guerrillamail.com,guerrillamail.net,guerrillamail.org,sharklasers.com,grr.la,10minutemail.com,10minutemail.net,temp-mail.org,tempmail.com,throwawaymail.com,yopmail.com,maildrop.cc,dispostable.com,getnada.com',
  'registration_abuse_setting.normalize_email_aliases': true,
  'registration_abuse_setting.risk_enabled': true,
  'registration_abuse_setting.medium_threshold': 3,
  'registration_abuse_setting.high_threshold': 6,
  'registration_abuse_setting.minimum_verification_seconds': 5,
  'registration_abuse_setting.subnet_risk_count': 5,
  'registration_abuse_setting.blacklist_enabled': true,
  'registration_abuse_setting.candidate_hits': 3,
  'registration_abuse_setting.alert_enabled': false,
  'registration_abuse_setting.alert_threshold': 20,
  'registration_abuse_setting.alert_window_minutes': 10,
  'registration_abuse_setting.retention_days': 30,
}
