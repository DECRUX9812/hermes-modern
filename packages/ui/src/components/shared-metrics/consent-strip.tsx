import { useStore } from '@nanostores/react'
import { useMemo, useState } from 'react'

import { useGatewayRequest } from '@/app/gateway/hooks/use-gateway-request'
import { Button } from '@/components/ui/button'
import { Codicon } from '@/components/ui/codicon'
import { useI18n } from '@/i18n'
import { notifyError } from '@/store/notifications'
import { $activeGatewayProfile, normalizeProfileKey } from '@/store/profile'
import {
  $sharedMetricsConsent,
  $sharedMetricsDetailsOpen,
  answerSharedMetricsOffer,
  type SharedMetricsChoice,
  sharedMetricsProfileRequester
} from '@/store/shared-metrics'

const CHOICES: readonly SharedMetricsChoice[] = ['share', 'local', 'off']

/**
 * The first-run shared-metrics offer, in the composer status stack beside the
 * free-tier strip: it never blocks the composer or takes focus, and it stays
 * until one of the three equal answers is saved (the backend's `decided` is
 * the only latch). "Details" opens the full explainer the host paints.
 */
export function SharedMetricsConsentStrip() {
  const { requestGateway } = useGatewayRequest()
  const { t } = useI18n()
  const copy = t.sharedMetrics
  const profile = normalizeProfileKey(useStore($activeGatewayProfile))
  const reask = useStore($sharedMetricsConsent)?.reask === true
  const [saving, setSaving] = useState(false)

  const scopedRequest = useMemo(() => sharedMetricsProfileRequester(requestGateway, profile), [profile, requestGateway])

  const choose = async (choice: SharedMetricsChoice) => {
    setSaving(true)

    try {
      await answerSharedMetricsOffer(scopedRequest, choice)
    } catch (err) {
      notifyError(err, copy.saveFailed)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section
      aria-label={copy.consentTitle}
      className="rounded-xl border border-(--ui-stroke-secondary) bg-(--ui-chat-bubble-background) shadow-sm"
    >
      <div className="flex items-start gap-2.5 px-3 pt-2.5">
        <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-(--ui-bg-tertiary) text-(--ui-text-tertiary)">
          <Codicon aria-hidden name="graph" size="0.8rem" />
        </span>
        <div className="min-w-0 flex-1 pb-1">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-[0.78rem] font-medium leading-5 text-foreground/95">{copy.consentTitle}</h2>
            <Button
              className="-mr-1.5 shrink-0 text-muted-foreground/75 hover:text-foreground/90"
              onClick={() => $sharedMetricsDetailsOpen.set(true)}
              size="micro"
              type="button"
              variant="text"
            >
              {copy.stripDetails}
            </Button>
          </div>
          <p className="mt-0.5 text-[0.72rem] leading-4 text-muted-foreground/85">
            {reask ? copy.stripReaskBody : copy.stripBody}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-x-1 gap-y-0.5 px-2 pb-1.5">
        {CHOICES.map(choice => (
          <Button
            className="text-foreground/85 hover:text-foreground"
            disabled={saving}
            key={choice}
            onClick={() => void choose(choice)}
            size="micro"
            type="button"
            variant="text"
          >
            {copy.stripChoices[choice]}
          </Button>
        ))}
      </div>
    </section>
  )
}
