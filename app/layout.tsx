import type { Metadata } from "next";
import "./globals.css";
import { Toaster } from "@/components/ui/sonner";

export const metadata: Metadata = {
  title: {
    default: "Looplane — Keep up. Stay connected.",
    template: "%s · Looplane",
  },
  description:
    "A little structure for your creator circle. Organize shared X posts and keep a private reading queue.",
  icons: {
    icon: "/looplane.png",
    shortcut: "/looplane.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
        <Toaster theme="light" richColors position="bottom-right" />
      </body>
    </html>
  );
}
