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
import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowLeft,
  BadgeCheck,
  Building2,
  Check,
  CircleAlert,
  Loader2,
  UserRound,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { z } from 'zod'

import { sideDrawerContentClassName } from '@/components/drawer-layout'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { toIntlLocale } from '@/i18n/languages'
import { formatTimestampRelative } from '@/lib/format'
import { getServerErrorMessage } from '@/lib/server-error-message'
import { useIdentityVerificationGate } from '@/stores/identity-verification-store'

import type {
  IdentityVerificationInput,
  IdentityVerificationResult,
  IdentityVerificationType,
} from '../api'
import { useIdentityVerification } from '../hooks/use-identity-verification'

const personalFormSchema = z.object({
  real_name: z
    .string()
    .trim()
    .min(2, 'Enter your real name')
    .max(64, 'Enter your real name'),
  id_number: z
    .string()
    .trim()
    .regex(/^\d{17}[\dXx]$/, 'Enter a valid 18-digit ID number'),
})

function createEnterpriseFormSchema(requiresLegalRepresentative: boolean) {
  return z
    .object({
      enterprise_name: z
        .string()
        .trim()
        .min(2, 'Enter the enterprise name')
        .max(128, 'Enter the enterprise name'),
      credit_code: z
        .string()
        .trim()
        .regex(
          /^[0-9A-HJ-NPQRTUWXY]{18}$/i,
          'Enter a valid 18-character unified social credit code'
        ),
      legal_person_name: z.string().trim(),
      legal_person_id_number: z.string().trim(),
    })
    .superRefine((values, context) => {
      if (!requiresLegalRepresentative) return
      if (
        values.legal_person_name.length < 2 ||
        values.legal_person_name.length > 64
      ) {
        context.addIssue({
          code: 'custom',
          path: ['legal_person_name'],
          message: 'Enter the legal representative name',
        })
      }
      if (!/^\d{17}[\dXx]$/.test(values.legal_person_id_number)) {
        context.addIssue({
          code: 'custom',
          path: ['legal_person_id_number'],
          message: 'Enter a valid 18-digit ID number',
        })
      }
    })
}

type PersonalFormValues = z.infer<typeof personalFormSchema>
type EnterpriseFormValues = z.infer<
  ReturnType<typeof createEnterpriseFormSchema>
>

type Step = 'type' | 'form' | 'submitting' | 'success' | 'failure'

function PersonalIdentityForm(props: {
  submitting: boolean
  onSubmit: (input: IdentityVerificationInput) => void
}) {
  const { t } = useTranslation()
  const form = useForm<PersonalFormValues>({
    resolver: zodResolver(personalFormSchema),
    defaultValues: { real_name: '', id_number: '' },
  })
  const submit = (values: PersonalFormValues) =>
    props.onSubmit({
      verification_type: 'personal',
      real_name: values.real_name.trim(),
      id_number: values.id_number.trim().toUpperCase(),
    })
  return (
    <Form {...form}>
      <form
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit(submit)()
        }}
      >
        <FormField
          control={form.control}
          name='real_name'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Real name')}</FormLabel>
              <FormControl>
                <Input autoComplete='name' {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='id_number'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('ID number')}</FormLabel>
              <FormControl>
                <Input autoComplete='off' maxLength={18} {...field} />
              </FormControl>
              <FormDescription>
                {t('18-digit mainland China resident ID number')}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        <Button type='submit' className='w-full' disabled={props.submitting}>
          {props.submitting && <Loader2 className='size-4 animate-spin' />}
          {t('Submit verification')}
        </Button>
      </form>
    </Form>
  )
}

function EnterpriseIdentityForm(props: {
  submitting: boolean
  requiresLegalRepresentative: boolean
  onSubmit: (input: IdentityVerificationInput) => void
}) {
  const { t } = useTranslation()
  const schema = useMemo(
    () => createEnterpriseFormSchema(props.requiresLegalRepresentative),
    [props.requiresLegalRepresentative]
  )
  const form = useForm<EnterpriseFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      enterprise_name: '',
      credit_code: '',
      legal_person_name: '',
      legal_person_id_number: '',
    },
  })
  const submit = (values: EnterpriseFormValues) =>
    props.onSubmit({
      verification_type: 'enterprise',
      enterprise_name: values.enterprise_name.trim(),
      credit_code: values.credit_code.trim().toUpperCase(),
      ...(props.requiresLegalRepresentative
        ? {
            legal_person_name: values.legal_person_name.trim(),
            legal_person_id_number: values.legal_person_id_number
              .trim()
              .toUpperCase(),
          }
        : {}),
    })
  return (
    <Form {...form}>
      <form
        className='space-y-4'
        onSubmit={(event) => {
          event.preventDefault()
          void form.handleSubmit(submit)()
        }}
      >
        <FormField
          control={form.control}
          name='enterprise_name'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Enterprise name')}</FormLabel>
              <FormControl>
                <Input autoComplete='organization' {...field} />
              </FormControl>
              <FormMessage />
            </FormItem>
          )}
        />
        <FormField
          control={form.control}
          name='credit_code'
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t('Unified social credit code')}</FormLabel>
              <FormControl>
                <Input autoComplete='off' maxLength={18} {...field} />
              </FormControl>
              <FormDescription>
                {t('18-character unified social credit code')}
              </FormDescription>
              <FormMessage />
            </FormItem>
          )}
        />
        {props.requiresLegalRepresentative ? (
          <>
            <FormField
              control={form.control}
              name='legal_person_name'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Legal representative name')}</FormLabel>
                  <FormControl>
                    <Input autoComplete='name' {...field} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='legal_person_id_number'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Legal representative ID number')}</FormLabel>
                  <FormControl>
                    <Input autoComplete='off' maxLength={18} {...field} />
                  </FormControl>
                  <FormDescription>
                    {t('18-digit mainland China resident ID number')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </>
        ) : null}
        <Button type='submit' className='w-full' disabled={props.submitting}>
          {props.submitting && <Loader2 className='size-4 animate-spin' />}
          {t('Submit verification')}
        </Button>
      </form>
    </Form>
  )
}

export function IdentityVerificationSheet({
  onVerified,
  required = false,
}: {
  onVerified?: (result: IdentityVerificationResult) => void
  required?: boolean
} = {}) {
  const { t, i18n } = useTranslation()
  const locale = toIntlLocale(i18n.resolvedLanguage || i18n.language)
  const sheetOpen = useIdentityVerificationGate((state) => state.sheetOpen)
  const setSheetOpen = useIdentityVerificationGate(
    (state) => state.setSheetOpen
  )
  const { status, loading, submit, submitting } =
    useIdentityVerification(required)
  const [step, setStep] = useState<Step>('type')
  const [verificationType, setVerificationType] =
    useState<IdentityVerificationType>('personal')
  const [failureMessage, setFailureMessage] = useState('')
  const [result, setResult] = useState<IdentityVerificationResult | null>(null)
  const wasOpen = useRef(false)

  useEffect(() => {
    // Only reset when the drawer transitions from closed to open. A status
    // refetch after submission must not replace the success screen.
    if (sheetOpen && !wasOpen.current) {
      setStep('type')
      setFailureMessage('')
      setResult(null)
      const types = status?.types ?? []
      setVerificationType(
        types.includes('personal') ? 'personal' : 'enterprise'
      )
    }
    wasOpen.current = sheetOpen
  }, [sheetOpen, status])

  const availableTypes = status?.types ?? []
  const lockedUntil = status?.locked_until ?? 0
  const isLocked = lockedUntil * 1000 > Date.now()

  const chooseType = (type: IdentityVerificationType) => {
    setVerificationType(type)
    setStep('form')
  }

  const verify = async (input: IdentityVerificationInput) => {
    setStep('submitting')
    try {
      const outcome = await submit(input)
      setResult(outcome)
      setStep('success')
      onVerified?.(outcome)
    } catch (error) {
      setFailureMessage(
        getServerErrorMessage(error, t('Real-name verification failed'))
      )
      setStep('failure')
    }
  }

  const close = () => setSheetOpen(false)

  let activeStep = 2
  if (step === 'type') activeStep = 0
  else if (step === 'form') activeStep = 1
  const stepState = (
    index: number
  ): 'completed' | 'active' | 'pending' | 'failed' => {
    if (step === 'success' && index === 2) return 'completed'
    if (step === 'failure' && index === 2) return 'failed'
    if (index < activeStep) return 'completed'
    if (index === activeStep) return 'active'
    return 'pending'
  }
  const steps = [
    {
      title: t('Verification type'),
      description: t('Choose personal or enterprise verification'),
    },
    {
      title: t('Verification information'),
      description: t('Enter the required verification information'),
    },
    {
      title: t('Verification result'),
      description: t('Wait for the provider result'),
    },
  ]

  const circleClass = (state: ReturnType<typeof stepState>) => {
    switch (state) {
      case 'completed':
        return 'border-primary bg-primary text-primary-foreground'
      case 'active':
        return 'border-primary text-primary bg-background'
      case 'failed':
        return 'border-destructive text-destructive bg-background'
      default:
        return 'border-border text-muted-foreground bg-background'
    }
  }

  const stepMarker = (state: ReturnType<typeof stepState>, index: number) => {
    if (state === 'completed') return <Check className='size-3.5' />
    if (state === 'failed') return <CircleAlert className='size-3.5' />
    return index + 1
  }

  return (
    <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
      <SheetContent className={sideDrawerContentClassName('sm:max-w-[720px]')}>
        <SheetHeader>
          <SheetTitle>{t('Real-name verification')}</SheetTitle>
          <SheetDescription>
            {t(
              'Complete verification to use the restricted actions on this site.'
            )}
          </SheetDescription>
        </SheetHeader>

        <div className='flex min-h-0 flex-1 gap-4 px-4 pb-6 sm:gap-6 sm:px-6'>
          <ol
            className='flex w-8 shrink-0 flex-col sm:w-44'
            aria-label={t('Verification steps')}
          >
            {steps.map((item, index) => {
              const state = stepState(index)
              const isLast = index === steps.length - 1
              return (
                <li
                  key={item.title}
                  className='relative flex gap-2.5 pb-8 last:pb-0'
                  aria-current={state === 'active' ? 'step' : undefined}
                >
                  <span
                    className={`relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-medium ${circleClass(
                      state
                    )}`}
                  >
                    {stepMarker(state, index)}
                  </span>
                  {!isLast ? (
                    <span
                      aria-hidden='true'
                      className={`absolute top-7 left-3.5 h-[calc(100%-1.75rem)] w-px ${
                        state === 'completed' ? 'bg-primary' : 'bg-border'
                      }`}
                    />
                  ) : null}
                  <span className='hidden min-w-0 sm:block'>
                    <span
                      className={`block text-sm font-medium ${
                        state === 'active' || state === 'completed'
                          ? 'text-foreground'
                          : 'text-muted-foreground'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className='text-muted-foreground mt-0.5 block text-xs leading-snug'>
                      {item.description}
                    </span>
                  </span>
                </li>
              )
            })}
          </ol>
          <div className='min-w-0 flex-1 space-y-5 overflow-y-auto'>
            {step === 'type' ? (
              <div className='space-y-3'>
                <p className='text-sm font-medium'>
                  {t('Choose a verification type')}
                </p>
                {isLocked ? (
                  <Alert variant='destructive'>
                    <AlertDescription>
                      {t(
                        'Too many failed attempts. Try again after {{time}}.',
                        {
                          time: formatTimestampRelative(
                            lockedUntil,
                            'seconds',
                            locale
                          ),
                        }
                      )}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {loading ? (
                  <div
                    className='text-muted-foreground flex items-center gap-2 py-4 text-sm'
                    role='status'
                  >
                    <Loader2 className='size-4 animate-spin' />
                    {t('Loading...')}
                  </div>
                ) : null}
                {status?.verified ? (
                  <Alert>
                    <AlertDescription>
                      {t('This account is already verified')}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {!loading &&
                !status?.verified &&
                availableTypes.length === 0 ? (
                  <Alert>
                    <AlertDescription>
                      {t(
                        'No verification type is enabled by the administrator.'
                      )}
                    </AlertDescription>
                  </Alert>
                ) : null}
                {!status?.verified
                  ? availableTypes.map((type) => {
                      const isEnterprise = type === 'enterprise'
                      return (
                        <button
                          key={type}
                          type='button'
                          className='hover:border-primary/60 hover:bg-muted/40 flex w-full items-start gap-3 rounded-xl border p-4 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50'
                          onClick={() => chooseType(type)}
                          disabled={isLocked}
                        >
                          <span className='bg-muted flex size-10 shrink-0 items-center justify-center rounded-full'>
                            {isEnterprise ? (
                              <Building2 className='size-5' />
                            ) : (
                              <UserRound className='size-5' />
                            )}
                          </span>
                          <span className='min-w-0 space-y-0.5'>
                            <span className='block text-sm font-medium'>
                              {isEnterprise
                                ? t('Enterprise verification')
                                : t('Personal verification')}
                            </span>
                            <span className='text-muted-foreground block text-xs'>
                              {isEnterprise
                                ? t('Verify an enterprise name and credit code')
                                : t('Verify your real name and ID number')}
                            </span>
                          </span>
                        </button>
                      )
                    })
                  : null}
              </div>
            ) : null}

            {step === 'form' ? (
              <div className='space-y-4'>
                <Button
                  type='button'
                  variant='ghost'
                  size='sm'
                  className='-ml-2'
                  onClick={() => setStep('type')}
                >
                  <ArrowLeft className='size-4' />
                  {t('Change verification type')}
                </Button>
                <div className='space-y-1'>
                  <p className='text-sm font-medium'>
                    {verificationType === 'enterprise'
                      ? t('Enterprise verification')
                      : t('Personal verification')}
                  </p>
                  <p className='text-muted-foreground text-xs'>
                    {t(
                      'Your information is sent to the configured verification provider and stored only in masked form.'
                    )}
                  </p>
                </div>
                {verificationType === 'enterprise' ? (
                  <EnterpriseIdentityForm
                    submitting={submitting}
                    requiresLegalRepresentative={
                      status?.enterprise_requires_legal_representative ?? false
                    }
                    onSubmit={(input) => void verify(input)}
                  />
                ) : (
                  <PersonalIdentityForm
                    submitting={submitting}
                    onSubmit={(input) => void verify(input)}
                  />
                )}
              </div>
            ) : null}

            {step === 'submitting' ? (
              <div
                className='flex flex-col items-center gap-3 py-10 text-center'
                role='status'
              >
                <Loader2 className='text-primary size-8 animate-spin' />
                <p className='text-sm font-medium'>
                  {t('Verifying, please wait')}
                </p>
                <p className='text-muted-foreground text-xs'>
                  {t('This usually takes a few seconds.')}
                </p>
              </div>
            ) : null}

            {step === 'success' ? (
              <div className='space-y-4 py-6 text-center'>
                <BadgeCheck className='mx-auto size-12 text-emerald-500' />
                <div className='space-y-1'>
                  <p className='text-lg font-semibold'>
                    {t('Real-name verification succeeded')}
                  </p>
                  <p className='text-muted-foreground text-sm'>
                    {t('You can now use the restricted features.')}
                  </p>
                </div>
                {result ? (
                  <dl className='bg-muted/40 space-y-1 rounded-xl border p-3 text-left text-sm'>
                    <div className='flex justify-between gap-3'>
                      <dt className='text-muted-foreground'>
                        {t('Verification type')}
                      </dt>
                      <dd className='font-medium'>
                        {result.verification_type === 'enterprise'
                          ? t('Enterprise verification')
                          : t('Personal verification')}
                      </dd>
                    </div>
                    <div className='flex justify-between gap-3'>
                      <dt className='text-muted-foreground'>
                        {result.verification_type === 'enterprise'
                          ? t('Enterprise name')
                          : t('Real name')}
                      </dt>
                      <dd className='font-medium'>
                        {result.verification_type === 'enterprise'
                          ? result.enterprise_name_masked
                          : result.name_masked}
                      </dd>
                    </div>
                    <div className='flex justify-between gap-3'>
                      <dt className='text-muted-foreground'>
                        {result.verification_type === 'enterprise'
                          ? t('Unified social credit code')
                          : t('ID number')}
                      </dt>
                      <dd className='font-medium'>
                        {result.verification_type === 'enterprise'
                          ? result.credit_code_masked
                          : result.id_number_masked}
                      </dd>
                    </div>
                  </dl>
                ) : null}
                <Button type='button' className='w-full' onClick={close}>
                  {t('Done')}
                </Button>
              </div>
            ) : null}

            {step === 'failure' ? (
              <div className='space-y-4 py-6 text-center'>
                <CircleAlert className='text-destructive mx-auto size-12' />
                <div className='space-y-1'>
                  <p className='text-lg font-semibold'>
                    {t('Real-name verification failed')}
                  </p>
                  <p className='text-muted-foreground text-sm'>
                    {failureMessage}
                  </p>
                </div>
                <div className='flex gap-2'>
                  <Button
                    type='button'
                    variant='outline'
                    className='flex-1'
                    onClick={() => setStep('form')}
                  >
                    {t('Try again')}
                  </Button>
                  <Button type='button' className='flex-1' onClick={close}>
                    {t('Close')}
                  </Button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  )
}
