import { data, useLoaderData, type LoaderFunctionArgs } from "react-router";

import { PublicCertificateShell, ServiceUnavailable } from "@/components/certificates/PublicCertificateShell";
import { PublicCertificateRecord } from "@/components/certificates/PublicCertificateRecord";
import {
  fetchCertificateVerification,
  type CertificateVerification,
} from "@/server/public/certificate.server";

type LoaderData = { token: string; verification: CertificateVerification | null };

export async function loader({ params }: LoaderFunctionArgs) {
  const token = String(params.token || "").trim();
  try {
    return data<LoaderData>({ token, verification: await fetchCertificateVerification(token) });
  } catch {
    return data<LoaderData>({ token: "", verification: null }, { status: 503 });
  }
}

export function headers() {
  return {
    "Referrer-Policy": "no-referrer",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow",
  };
}

export const meta = ({ data }: { data?: LoaderData }) => {
  const verification = data?.verification;
  const title =
    verification?.status === "INVALID"
      ? "Invalid certificate | IEEE Sahrdaya"
      : `Verify ${verification?.credentialId || "certificate"} | IEEE Sahrdaya`;
  return [
    { title },
    { name: "description", content: "Verify an IEEE Sahrdaya Student Branch certificate credential." },
    { name: "robots", content: "noindex, nofollow" },
  ];
};
export default function CertificateVerificationRoute() {
  const { token, verification } = useLoaderData() as LoaderData;
  return (
    <PublicCertificateShell>
      {verification ? (
        <PublicCertificateRecord verification={verification} token={token} />
      ) : (
        <ServiceUnavailable />
      )}
    </PublicCertificateShell>
  );
}
