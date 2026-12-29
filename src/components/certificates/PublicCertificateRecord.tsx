import { Download } from "lucide-react";
import { Link } from "react-router";
import { motion, useReducedMotion } from "framer-motion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  certificateStatusPresentation,
  formatCertificateIssueDate,
  labelCertificateType,
} from "@/lib/certificate-verification";
import type { CertificateVerification } from "@/server/public/certificate.server";

export function PublicCertificateRecord({
  verification: v,
  token,
  query,
}: {
  verification: CertificateVerification;
  token?: string;
  query?: string;
}) {
  const view = certificateStatusPresentation(v.status);
  const reduce = useReducedMotion();
  const invalid = v.status === "INVALID";
  return (
    <Card className="overflow-hidden rounded-3xl border-slate-200 bg-white p-0 text-[#10253f] shadow-sm">
      <div className={`flex items-start gap-3 border-b p-5 md:p-7 ${view.classes}`}>
        <motion.div
          initial={reduce ? false : { scale: 0.85 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", damping: 12 }}
        >
          <view.icon className="size-7" />
        </motion.div>
        <div className="flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-tight">{view.title}</h2>
            <Badge className={view.badge}>{v.status}</Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed">{view.body}</p>
        </div>
      </div>
      <div className="px-5 pb-6 md:px-8 md:pb-8 [overflow-wrap:anywhere]">
        {invalid ? (
          <>
            {query && <p className="mb-2 font-mono text-sm">Checked ID: {query}</p>}
            <p>
              Check the printed ID or{" "}
              <Link className="font-semibold text-ieee-blue underline" to="/contact">
                contact the branch
              </Link>
              .
            </p>
          </>
        ) : (
          <>
            <p className="text-2xl font-semibold tracking-tight md:text-3xl">{v.recipientName}</p>
            <p className="mt-1 text-slate-600">{v.event}</p>
            <dl className="mt-5 grid gap-3 sm:gap-5 border-t border-slate-200 pt-5 sm:grid-cols-2">
              {[
                ["Credential ID", v.credentialId],
                ["Issued", formatCertificateIssueDate(v.issueDate)],
                ["Certificate", labelCertificateType(v.certificateType)],
                ["Issuer", v.issuer],
              ].map(([title, value]) => (
                <div key={title}>
                  <dt className="text-xs font-medium text-slate-600">{title}</dt>
                  <dd className="mt-1 text-sm font-semibold">{value || "—"}</dd>
                </div>
              ))}
            </dl>
            {token && v.status === "ACTIVE" && (
              <div className="mt-6 grid grid-cols-2 gap-2">
                {["PDF", "PNG"].map((format, i) => (
                  <Button
                    key={format}
                    variant={i ? "outline" : "default"}
                    className={`h-11 rounded-full px-2 sm:px-5 ${!i ? "bg-ieee-blue text-white hover:bg-[#004876]" : ""}`}
                    asChild
                  >
                    <a href={`/c/${encodeURIComponent(token)}/certificate.${format.toLowerCase()}`}>
                      <Download />
                      <span>
                        <span className="sr-only min-[375px]:not-sr-only">Download </span>
                        {format}
                      </span>
                    </a>
                  </Button>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </Card>
  );
}
