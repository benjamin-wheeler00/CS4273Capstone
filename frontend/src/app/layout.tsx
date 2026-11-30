/* frontend/src/app/layout.tsx --------------------------------------------------------------------------------------------------------------------------

  This file contains the RootLayout component for the application.
  It sets up the global layout, including fonts and metadata, and wraps the application with a navigation bar.

-------------------------------------------------------------------------------------------------------------------------------------------------------*/ 

import type { Metadata } from "next";
import { Geist, Geist_Mono, Roboto } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/navbar";

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
 Load Google Fonts using the next/font/google package. These fonts will be used throughout the application.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Load the Geist Mono font with a custom CSS variable and specify the Latin subset.
--------------------------------------------------------------------------------------------------------------------------------------------------------*/
const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Load the Roboto font with specified weights, a custom CSS variable, and the Latin subset.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
const roboto = Roboto({
  weight: ["300", "400", "500", "700"],
  variable: "--font-roboto",
  subsets: ["latin"],
});

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Define metadata for the application, including the title and description.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
export const metadata: Metadata = {
  title: "Call Analysis Tool",
  description: "Grade EMS calls with the help of AI",
};

/*-------------------------------------------------------------------------------------------------------------------------------------------------------
  Function that defines the root layout for the application.
  It wraps the application with a navigation bar and sets up the global layout.
-------------------------------------------------------------------------------------------------------------------------------------------------------*/
export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${roboto.variable} antialiased`}
      >
        <div className="flex">
          <Navbar />
          <div className="flex-1">{children}</div>
        </div>
      </body>
    </html>
  );
}
