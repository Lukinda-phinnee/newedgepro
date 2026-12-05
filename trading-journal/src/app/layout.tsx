import type { Metadata } from "next";
import { ThemeProvider } from "@/components/theme-provider";
import { OperationFeedbackProvider } from "@/components/ui/operation-feedback";
import "./globals.css";

export const metadata: Metadata = {
  title: "EdgePro — Trading Journal",
  description:
    "A professional trading journal to track, analyze, and improve your trading performance.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="font-sans antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="dark"
          enableSystem
          disableTransitionOnChange
        >
          <OperationFeedbackProvider>{children}</OperationFeedbackProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
