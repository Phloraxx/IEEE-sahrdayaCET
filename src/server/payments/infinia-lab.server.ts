import { jobsEnabled } from "@/server/jobs/enabled.server";
import { deploymentNamespace, getConfig, paymentConfigured, readProviderPayment } from './paygate';
import { checkCollector, pollingMode, referenceFor } from './polling';

// The isolated rehearsal has its own event and a private, network-local lab.
// No live merchant, pilot, other event or regular staging deployment qualifies.
export function infiniaLab(eventId?: string | null) {
  const config = getConfig();
  return eventId === 'infinia-3-staging' && process.env.DEPLOY_ENV === 'staging' &&
    deploymentNamespace() === 'staging' && jobsEnabled() && pollingMode() && config.sandbox &&
    config.url === 'http://127.0.0.1:18491' && paymentConfigured(config) &&
    config.apiKey === process.env.PAYGATE_LAB_API_KEY &&
    (process.env.PAYGATE_LAB_SIMULATOR_SECRET?.length ?? 0) >= 32;
}

// Called only after checking the session owns this pending registration. Use
// the server's stored ID, never a client payment ID or amount. Only the regular
// merchant GET + reconciliation path may confirm a booking or issue a ticket.
export async function simulateLabPayment(session: {
  registrationId: string; event: { id: string } | null; provider: string;
  paymentId: string; amount: number; payableAmountPaise: number;
  upiUri: string; manualReview: boolean; providerStatus: string;
}) {
  if (!infiniaLab(session.event?.id) || session.provider !== 'paygate' ||
      session.providerStatus !== 'pending' || session.manualReview || !session.upiUri ||
      !/^pay_[a-f0-9]{28}$/.test(session.paymentId)) return false;
  const config = getConfig();
  await checkCollector(fetch, config.url, false);
  const read = await readProviderPayment(session.paymentId, {
    registrationId: session.registrationId, paymentId: session.paymentId,
    environment: 'staging', externalId: referenceFor('staging', session.registrationId),
    expectedAmountRupees: session.amount,
  });
  if (read.kind !== 'ok' || read.payment.payableAmountPaise !== session.payableAmountPaise) return false;
  if (read.payment.status === 'paid') return true;
  if (read.payment.status !== 'pending' || read.payment.upiUri !== session.upiUri ||
      !new URL(session.upiUri).searchParams.get('pa')?.endsWith('@invalid')) return false;
  const result = await fetch(`${config.url}/desk/simulate`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
    headers: { Authorization: `Bearer ${process.env.PAYGATE_LAB_SIMULATOR_SECRET}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: session.paymentId }),
  });
  return result.ok;
}
