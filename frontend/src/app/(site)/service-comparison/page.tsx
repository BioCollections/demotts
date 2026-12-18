import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { brand } from "@/brand";
import { ContentPage } from "@/components/content-page";
import { No, Yes } from "@/components/yes-no";

export const metadata: Metadata = { title: "Service Comparison Chart" };

export default function ServiceComparisonPage() {
  // The classic IKMS site has no comparison chart.
  if (brand.id !== "tts") notFound();

  return (
    <ContentPage title="Service Comparison Chart" width="wide">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>&nbsp;</th>
              <th>Talent Testing Service, Inc. (TTS)</th>
              <th>All Others</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <strong>Gold Standard Panel (GSP) Testing:</strong>
                <br /> - HIV-1 NAT
                <br /> - HIV Ag/Ab
                <br /> - HBsAg
                <br /> - Anti-HCV
                <br /> - Chlamydia
                <br /> - Gonorrhea
                <br /> - Trichomonas Vaginalis
                <br /> - Syphilis (RPR)
                <br /> - Treponema pallidum Antibody
              </td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>More than 300 Drawing Stations Across The United States</td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>
                24 Hour Turn Around Results{" "}
                <Link href="/results-availability-schedule">
                  (See Results Availability Schedule)
                </Link>
              </td>
              <td>
                <Yes />
              </td>
              <td>Maybe</td>
            </tr>
            <tr>
              <td>
                Same Day Test Results For Miami, Ft. Lauderdale, Tampa, Orlando,
                Northridge and Las Vegas Talents
              </td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>
                Authentication And Verification Technology For Printed Test
                Results
              </td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>Free Online Access To Producers</td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>Free Online Access To Talents</td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>
                Free Mobile Website For Android And iPhones, Access On The Go
              </td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>
                Over 500,000 Tests Performed In The Past 20 Years Of Operations
              </td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>Automated Verification Of Results Via LIS Before Posting</td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
            <tr>
              <td>QR Code Results Verification</td>
              <td>
                <Yes />
              </td>
              <td>
                <No />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </ContentPage>
  );
}
