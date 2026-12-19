import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RosterIQ — Workforce Operations",
  description: "Intelligent workforce scheduling and management",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
