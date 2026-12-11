import { LegalDocumentPage } from "@/components/settings/legal-document-page";

export function generateStaticParams() {
  return [
    { slug: "cookie-policy" },
    { slug: "privacy-policy" },
    { slug: "risk-policy" },
    { slug: "terms-of-service" },
  ];
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { slug } = await params;
  const { returnTo } = await searchParams;
  return <LegalDocumentPage slug={slug} returnTo={returnTo === "settings" ? "settings" : "sign-up"} />;
}
