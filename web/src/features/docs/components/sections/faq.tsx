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
import { Link } from '@tanstack/react-router'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { DOCS_SECTION_IDS } from '../../constants'
import { DocsFaq } from '../docs-faq'
import { DocsSection } from '../docs-section'

const linkClassName = 'text-primary underline'

function AnswerLinks(props: { children: ReactNode }) {
  return (
    <div className='mt-2 flex flex-wrap gap-x-4 gap-y-1'>{props.children}</div>
  )
}

export function Faq() {
  const { t } = useTranslation()

  return (
    <DocsSection
      id={DOCS_SECTION_IDS.faq}
      level={1}
      title={t('FAQ')}
      description={t(
        'Short answers to the errors and account questions readers ask most often.'
      )}
    >
      <DocsFaq
        items={[
          {
            question: t('Why do I get 401 Unauthorized?'),
            answer: (
              <>
                <p>
                  {t(
                    'The API key is missing, invalid, or expired. Send it as Authorization: Bearer <key>, check that the key is enabled, and confirm your IP is on its allowlist.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/keys' className={linkClassName}>
                    {t('Open API keys')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Why do I get 403 insufficient_user_quota?'),
            answer: (
              <>
                <p>
                  {t(
                    'The wallet or the bound subscription cannot cover the request. Top up the wallet or check the plan and its reset time.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/wallet' className={linkClassName}>
                    {t('Open Wallet')}
                  </Link>
                  <Link to='/my-subscriptions' className={linkClassName}>
                    {t('Open My subscriptions')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Why do I get 404 model not found?'),
            answer: (
              <>
                <p>
                  {t(
                    'The model name is wrong, the model is not available to your group, or the key is limited to other models. Compare the name with the model catalog.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/pricing' className={linkClassName}>
                    {t('Open Models & pricing')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Why do I get 429 Too Many Requests?'),
            answer: (
              <>
                <p>
                  {t(
                    'You exceeded the request window or cap for your group. Slow down, retry with backoff, and honor the Retry-After header. Contact support if you need a higher limit.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/tickets' className={linkClassName}>
                    {t('Open Support tickets')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('What should I do about 5xx or channel errors?'),
            answer: (
              <>
                <p>
                  {t(
                    'They are usually transient upstream or channel failures. Retry with exponential backoff, and include the request id when you open a support ticket.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/tickets' className={linkClassName}>
                    {t('Open Support tickets')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Why does streaming stop mid-response?'),
            answer: t(
              'A proxy or network hop is probably buffering or closing the stream early. Disable response buffering on proxies and raise client read timeouts for streaming requests.'
            ),
          },
          {
            question: t('Why is the price different from the provider?'),
            answer: (
              <>
                <p>
                  {t(
                    'Your group and key settings apply a price multiplier, and models can be billed per token, per request, per image, or with cache pricing. Compare the effective price with the charge recorded in the usage log.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/pricing' className={linkClassName}>
                    {t('Open Models & pricing')}
                  </Link>
                  <Link to='/usage-logs' className={linkClassName}>
                    {t('Open Usage Logs')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Where do I find the request id?'),
            answer: (
              <>
                <p>
                  {t(
                    'Errors include the request id, and the usage log detail shows it too. Include it when you contact support.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/usage-logs' className={linkClassName}>
                    {t('Open Usage Logs')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('How do I switch wallet and subscription billing?'),
            answer: (
              <>
                <p>
                  {t(
                    'Set the billing preference on the My subscriptions page to choose whether requests use a subscription, the wallet, or both.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/my-subscriptions' className={linkClassName}>
                    {t('Open My subscriptions')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('How do I invite teammates or buy seats?'),
            answer: (
              <>
                <p>
                  {t(
                    'Buy team seats from Subscription services, then invite members, assign roles, and create team keys in the team workspace.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/team-plans' className={linkClassName}>
                    {t('Open Subscription services')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('Do OpenAI, Claude, and Gemini SDKs work here?'),
            answer: (
              <>
                <p>
                  {t(
                    'Yes. See the Model integration section for base URL setup and samples for each SDK.'
                  )}
                </p>
                <AnswerLinks>
                  <a href='#model-integration' className={linkClassName}>
                    {t('Go to Model integration')}
                  </a>
                </AnswerLinks>
              </>
            ),
          },
          {
            question: t('How do I contact support?'),
            answer: (
              <>
                <p>
                  {t(
                    'Open a support ticket and include the request id, the model name, and the endpoint you called.'
                  )}
                </p>
                <AnswerLinks>
                  <Link to='/tickets' className={linkClassName}>
                    {t('Open Support tickets')}
                  </Link>
                </AnswerLinks>
              </>
            ),
          },
        ]}
      />
    </DocsSection>
  )
}
