const links = [
  ["Terms", "/terms-and-conditions"],
  ["Privacy", "/privacy-policy"],
  ["Confirmation & admission", "/shipping-and-delivery-policy"],
  ["Refunds & cancellation", "/refund-and-cancellation-policy"],
  ["Payment support", "/contact"],
] as const;

export function RegistrationPolicies({ refundPolicy }: { refundPolicy?: string }) {
  return (
    <div className="my-4 text-sm leading-6 text-slate-700">
      <p>Any fee covers participation in this programme and its listed services. Paid registrations require payment verification. Find your QR ticket in My events after confirmation.</p>
      {refundPolicy && <p className="mt-2 whitespace-pre-wrap break-words"><strong>Programme refund policy:</strong> {refundPolicy}</p>}
      <nav aria-label="Registration policies and support" className="flex flex-wrap gap-x-4">
        {links.map(([label, href]) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-ieee-blue underline underline-offset-4">
            {label}<span className="sr-only"> (opens in a new tab)</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
