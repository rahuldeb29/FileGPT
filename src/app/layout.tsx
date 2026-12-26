import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { Footer } from "./components/Footer";
import { GlobalFileDrop } from "./components/GlobalFileDrop";
import { Sidebar } from "./components/Sidebar";
import { SIDEBAR_SCRIPT } from "@/lib/sidebar";
import "./globals.css";
import "./workspace.css";
import "./live.css";
import "./studio.css";
import "./shell.css";

/** Self-hosted, so opening the page makes no request to a font service. Licence: fonts/OFL.txt. */
const mona = localFont({
  src: "./fonts/mona-sans-latin.woff2",
  weight: "200 900",
  declarations: [{ prop: "font-stretch", value: "75% 125%" }],
  variable: "--font-mona",
  display: "swap",
});

export const metadata: Metadata = {
  title: "FileGPT — Local file workspace",
  description:
    "Merge, split, compress and convert PDFs, Word, PowerPoint and Excel files, images, archives and data, for free. Files are processed on your device and never uploaded.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#18211d" },
  ],
};

/** Applies the saved or system theme before first paint, so there is no light flash in dark mode. */
const THEME_SCRIPT = `try{var t=localStorage.getItem("ff-theme");if(t==="dark"||(!t&&matchMedia("(prefers-color-scheme: dark)").matches))document.documentElement.classList.add("dark")}catch(e){}`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${mona.variable} antialiased`}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + SIDEBAR_SCRIPT }}
        />
      </head>
      <body className="app-shell">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-paper"
        >
          Skip to content
        </a>
        <Sidebar />
        <div className="app-main">
          <div className="flex-1">{children}</div>
          <Footer />
        </div>
        <GlobalFileDrop />
      </body>
    </html>
  );
}
