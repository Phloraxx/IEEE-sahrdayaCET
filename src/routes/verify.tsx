import { useEffect, useRef } from "react";
import { LoaderCircle, Search, ChevronDown } from "lucide-react";
import { data, Form, Link, useLoaderData, useNavigation, type LoaderFunctionArgs } from "react-router";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PublicCertificateShell, ServiceUnavailable } from "@/components/certificates/PublicCertificateShell";
import { PublicCertificateRecord } from "@/components/certificates/PublicCertificateRecord";
import {
  fetchCertificateVerificationById,
  type CertificateVerification,
} from "@/server/public/certificate.server";

type LoaderData = {
  query: string;
  verification: CertificateVerification | null;
  unavailable: boolean;
};

export async function loader({ request }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const query = String(url.searchParams.get("id") || "")
    .trim()
    .toUpperCase();
  if (!query) return data<LoaderData>({ query: "", verification: null, unavailable: false });
  try {
    return data<LoaderData>({
      query,
      verification: await fetchCertificateVerificationById(query),
      unavailable: false,
    });
  } catch {
    // A registry outage is not evidence that a credential is invalid.
    return data<LoaderData>({ query, verification: null, unavailable: true }, { status: 503 });
  }
}

export function headers({ parentHeaders }: { parentHeaders: Headers }) {
  const responseHeaders = new Headers(parentHeaders);
  responseHeaders.set("Referrer-Policy", "no-referrer");
  responseHeaders.set("Cache-Control", "no-store");
  responseHeaders.set("X-Content-Type-Options", "nosniff");
  responseHeaders.set("X-Robots-Tag", "noindex, nofollow");
  return responseHeaders;
}

export const meta = () => [
  { title: "Verify certificate | IEEE Sahrdaya" },
  { name: "description", content: "Verify an IEEE Sahrdaya Student Branch certificate by Credential ID." },
  { name: "robots", content: "noindex, nofollow" },
];
export default function VerifyCertificateRoute() {
  const { query, verification, unavailable } = useLoaderData<typeof loader>();
  const navigation = useNavigation();
  const checking = navigation.state !== "idle" && navigation.location?.pathname === "/verify";
  const resultRef = useRef<HTMLDivElement>(null);
  const submitted = useRef(false);

  useEffect(() => {
    if (!checking && submitted.current && (verification || unavailable)) {
      submitted.current = false;
      resultRef.current?.focus();
    }
  }, [checking, verification, unavailable]);

  return (
    <PublicCertificateShell lookup>
      <Card className="gap-3 rounded-3xl border-slate-200 bg-white p-5 text-[#10253f] shadow-sm md:p-8">
        <Form
          method="get"
          action="/verify#verification-result"
          onSubmit={() => {
            submitted.current = true;
          }}
        >
          <label htmlFor="credential-id" className="font-semibold">
            Credential ID
          </label>
          <p id="credential-help" className="mb-4 mt-1 text-sm text-slate-600">
            Enter the ID printed on your certificate. Capitalization doesn’t matter.
          </p>
          <div className="flex flex-col gap-3 sm:flex-row">
            <Input
              id="credential-id"
              name="id"
              key={query}
              defaultValue={query}
              required
              pattern={".*\\S.*"}
              title="Enter the complete Credential ID."
              aria-describedby="credential-help"
              spellCheck={false}
              autoComplete="off"
              placeholder="IEEESB-2026-ABC-XXXXXXXXXX"
              className="h-12 min-w-0 rounded-xl border-slate-300 bg-slate-50 px-4 text-base shadow-none placeholder:text-sm placeholder:text-slate-500 md:text-base"
            />
            <Button
              type="submit"
              disabled={checking}
              className="h-12 rounded-xl bg-ieee-blue px-7 text-white hover:bg-[#004876]"
            >
              {checking ? <LoaderCircle className="animate-spin" /> : <Search />}
              {checking ? "Checking…" : "Verify"}
            </Button>
          </div>
        </Form>
      </Card>
      <div
        id="verification-result"
        className="mt-5 scroll-mt-28 rounded-3xl focus-visible:outline-2 focus-visible:outline-ieee-blue"
        aria-live="polite"
        aria-busy={checking}
        ref={resultRef}
        tabIndex={-1}
      >
        {!checking &&
          (unavailable ? (
            <ServiceUnavailable />
          ) : verification ? (
            <PublicCertificateRecord key={query} verification={verification} query={query} />
          ) : null)}
      </div>
      <Collapsible className="px-2 text-sm text-slate-700">
        <h2>
          <CollapsibleTrigger className="group flex min-h-12 w-full items-center justify-between font-medium">
            How it works
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none" />
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent className="pb-4 leading-relaxed">
          Compare the name and event with the issuer’s record. Only active credentials are valid. Scan the QR
          code on an active certificate for downloads.{" "}
          <Link className="font-semibold text-ieee-blue underline" to="/contact">
            Get help
          </Link>
        </CollapsibleContent>
      </Collapsible>
    </PublicCertificateShell>
  );
}
