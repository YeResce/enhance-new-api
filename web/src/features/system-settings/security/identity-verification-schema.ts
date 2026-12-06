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

export const IDENTITY_VERIFICATION_ACTIONS = [
  'register',
  'api_call',
  'token_create',
  'topup',
  'checkin',
  'aff_transfer',
] as const

export type IdentityVerificationAction =
  (typeof IDENTITY_VERIFICATION_ACTIONS)[number]

const invalid = () => i18next.t('Invalid parameters')

const integer = z.coerce.number({ error: invalid }).int({ error: invalid })

function isAllowedEndpoint(value: string): boolean {
  try {
    const parsed = new URL(value)
    if (!parsed.hostname || parsed.username || parsed.password) return false
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol !== 'http:') return false
    const host = parsed.hostname.toLowerCase()
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]'
    )
  } catch {
    return false
  }
}

function isHeadersObject(value: string): boolean {
  try {
    const parsed: unknown = JSON.parse(value)
    if (
      Array.isArray(parsed) ||
      typeof parsed !== 'object' ||
      parsed === null
    ) {
      return false
    }
    const entries = Object.entries(parsed as Record<string, unknown>)
    for (const [name, headerValue] of entries) {
      if (!/^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/.test(name)) return false
      if (typeof headerValue !== 'string') return false
      if (headerValue.includes('\r') || headerValue.includes('\n')) return false
    }
    return true
  } catch {
    return false
  }
}

function isResponseSuccessPath(
  value: string,
  allowExpectedValues = false
): boolean {
  return value.split(',').every((responseCheck) => {
    const separator = allowExpectedValues ? responseCheck.indexOf('=') : -1
    const path =
      separator < 0
        ? responseCheck.trim()
        : responseCheck.slice(0, separator).trim()
    const expected =
      separator < 0 ? undefined : responseCheck.slice(separator + 1).trim()
    return (
      path
        .split('.')
        .every((segment) => /^[A-Za-z0-9_-]{1,64}$/.test(segment)) &&
      (expected === undefined || expected.length > 0)
    )
  })
}

export const identityVerificationSchema = z
  .object({
    enabled: z.boolean(),
    personal_enabled: z.boolean(),
    enterprise_enabled: z.boolean(),
    restricted_actions: z.array(z.enum(IDENTITY_VERIFICATION_ACTIONS)),
    provider_name: z.string().max(64),
    endpoint: z.string().max(2048),
    content_type: z.enum([
      'application/json',
      'application/x-www-form-urlencoded',
    ]),
    headers: z.string().max(8192),
    body_template: z.string().max(8192),
    api_key: z.string().max(4096),
    api_key_configured: z.boolean(),
    api_key_header: z.string().max(128),
    api_key_prefix: z.string().max(64),
    sign_mode: z.enum(['none', 'hmac_sha256']),
    sign_header: z.string().max(128),
    timestamp_header: z.string().max(128),
    sign_secret: z.string().max(4096),
    sign_secret_configured: z.boolean(),
    success_path: z.string().max(128),
    success_values: z.string().max(256),
    message_path: z.string().max(128),
    enterprise_endpoint: z.string().max(2048),
    enterprise_content_type: z.enum([
      'application/json',
      'application/x-www-form-urlencoded',
    ]),
    enterprise_headers: z.string().max(8192),
    enterprise_body_template: z.string().max(8192),
    enterprise_success_path: z.string().max(128),
    enterprise_success_values: z.string().max(256),
    enterprise_message_path: z.string().max(128),
    timeout_seconds: integer.min(1).max(30),
    max_attempts_per_hour: integer.min(1).max(100),
    lock_after_failures: integer.min(1).max(20),
    lock_minutes: integer.min(0).max(1440),
  })
  .superRefine((values, ctx) => {
    if (!values.enabled) return
    if (!values.personal_enabled && !values.enterprise_enabled) {
      ctx.addIssue({
        code: 'custom',
        path: ['personal_enabled'],
        message: i18next.t(
          'Enable personal verification, enterprise verification, or both'
        ),
      })
    }
    if (values.personal_enabled) {
      if (!values.endpoint.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['endpoint'],
          message: i18next.t(
            'Enter the identity verification endpoint before enabling the feature'
          ),
        })
      } else if (!isAllowedEndpoint(values.endpoint.trim())) {
        ctx.addIssue({
          code: 'custom',
          path: ['endpoint'],
          message: i18next.t(
            'The identity verification endpoint must use HTTPS (plain HTTP is allowed only for loopback hosts)'
          ),
        })
      }
      if (!values.success_path.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['success_path'],
          message: i18next.t(
            'Enter the response success path before enabling the feature'
          ),
        })
      } else if (!isResponseSuccessPath(values.success_path)) {
        ctx.addIssue({
          code: 'custom',
          path: ['success_path'],
          message: i18next.t('Invalid parameters'),
        })
      }
      if (values.headers.trim() && !isHeadersObject(values.headers)) {
        ctx.addIssue({
          code: 'custom',
          path: ['headers'],
          message: i18next.t(
            'Request headers must be a JSON object of string values'
          ),
        })
      }
      if (
        values.body_template.trim() &&
        (!values.body_template.includes('{{name}}') ||
          !values.body_template.includes('{{id_number}}'))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['body_template'],
          message: i18next.t(
            'The request body template must contain the name and id_number placeholders'
          ),
        })
      }
    }
    if (values.enterprise_enabled) {
      if (!values.enterprise_endpoint.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_endpoint'],
          message: i18next.t(
            'Enter the enterprise verification endpoint before enabling the feature'
          ),
        })
      } else if (!isAllowedEndpoint(values.enterprise_endpoint.trim())) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_endpoint'],
          message: i18next.t(
            'The identity verification endpoint must use HTTPS (plain HTTP is allowed only for loopback hosts)'
          ),
        })
      }
      if (!values.enterprise_success_path.trim()) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_success_path'],
          message: i18next.t(
            'Enter the enterprise response success path before enabling the feature'
          ),
        })
      } else if (!isResponseSuccessPath(values.enterprise_success_path, true)) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_success_path'],
          message: i18next.t('Invalid parameters'),
        })
      }
      if (
        values.enterprise_headers.trim() &&
        !isHeadersObject(values.enterprise_headers)
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_headers'],
          message: i18next.t(
            'Request headers must be a JSON object of string values'
          ),
        })
      }
      if (
        values.enterprise_body_template.trim() &&
        (!values.enterprise_body_template.includes('{{enterprise_name}}') ||
          !values.enterprise_body_template.includes('{{credit_code}}'))
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['enterprise_body_template'],
          message: i18next.t(
            'The enterprise request body template must contain the enterprise_name and credit_code placeholders'
          ),
        })
      }
    }
    if (
      values.sign_mode === 'hmac_sha256' &&
      !values.sign_secret &&
      !values.sign_secret_configured
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['sign_secret'],
        message: i18next.t(
          'Enter the signature secret before enabling HMAC signing'
        ),
      })
    }
  })

export type IdentityVerificationValues = z.output<
  typeof identityVerificationSchema
>
export type IdentityVerificationOptions = {
  [
    K in keyof IdentityVerificationValues as `identity_verification_setting.${K}`
  ]: IdentityVerificationValues[K]
}

export const identityVerificationDefaults: IdentityVerificationOptions = {
  'identity_verification_setting.enabled': false,
  'identity_verification_setting.personal_enabled': true,
  'identity_verification_setting.enterprise_enabled': false,
  'identity_verification_setting.restricted_actions': [],
  'identity_verification_setting.provider_name': '',
  'identity_verification_setting.endpoint': '',
  'identity_verification_setting.content_type': 'application/json',
  'identity_verification_setting.headers': '{}',
  'identity_verification_setting.body_template':
    '{"name":"{{name}}","id_number":"{{id_number}}"}',
  'identity_verification_setting.api_key': '',
  'identity_verification_setting.api_key_configured': false,
  'identity_verification_setting.api_key_header': '',
  'identity_verification_setting.api_key_prefix': '',
  'identity_verification_setting.sign_mode': 'none',
  'identity_verification_setting.sign_header': 'X-Signature',
  'identity_verification_setting.timestamp_header': 'X-Timestamp',
  'identity_verification_setting.sign_secret': '',
  'identity_verification_setting.sign_secret_configured': false,
  'identity_verification_setting.success_path': '',
  'identity_verification_setting.success_values': 'true,1',
  'identity_verification_setting.message_path': '',
  'identity_verification_setting.enterprise_endpoint': '',
  'identity_verification_setting.enterprise_content_type': 'application/json',
  'identity_verification_setting.enterprise_headers': '{}',
  'identity_verification_setting.enterprise_body_template':
    '{"enterprise_name":"{{enterprise_name}}","credit_code":"{{credit_code}}"}',
  'identity_verification_setting.enterprise_success_path': '',
  'identity_verification_setting.enterprise_success_values': 'true,1',
  'identity_verification_setting.enterprise_message_path': '',
  'identity_verification_setting.timeout_seconds': 10,
  'identity_verification_setting.max_attempts_per_hour': 5,
  'identity_verification_setting.lock_after_failures': 5,
  'identity_verification_setting.lock_minutes': 30,
}
