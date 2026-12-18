import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/brand";
import { ContentPage } from "@/components/content-page";

export const metadata: Metadata = { title: "Results Availability Schedule" };

export default function ResultsAvailabilitySchedulePage() {
  return (
    <ContentPage title="Results Availability Schedule" width="wide">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Draw on</th>
              <th>If collected at TTS Miami by 12:00pm EST</th>
              <th>If collected at TTS Las Vegas & Northridge by 4:00pm PST</th>
              <th>
                If collected in TTS Tampa, Orlando, Fort Lauderdale by 4:00pm
                EST
              </th>
              <th>If collected at a Non TTS site (ADF)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Monday</td>
              <td>Same day by 8:00pm EST / 5:00pm PST</td>
              <td>Tuesday by 10:00am EST / 7:00am PST</td>
              <td>Tuesday by 3:00am EST / 12:00am PST</td>
              <td>Tuesday by 8:00pm EST / 5:00pm PST</td>
            </tr>
            <tr>
              <td>Tuesday</td>
              <td>Same day by 8:00pm EST / 5:00pm PST</td>
              <td>Wednesday by 10:00am EST / 7:00am PST</td>
              <td>Wednesday by 3:00am EST / 12:00am PST</td>
              <td>Wednesday by 8:00pm EST / 5:00pm PST</td>
            </tr>
            <tr>
              <td>Wednesday</td>
              <td>Same day by 8:00pm EST / 5:00pm PST</td>
              <td>Thursday by 10:00am EST / 7:00am PST</td>
              <td>Thursday by 3:00am EST / 12:00am PST</td>
              <td>Thursday by 8:00pm EST / 5:00pm PST</td>
            </tr>
            <tr>
              <td>Thursday</td>
              <td>Same day by 8:00pm EST / 5:00pm PST</td>
              <td>Friday by 10:00am EST / 7:00am PST</td>
              <td>Friday by 3:00am EST / 12:00am PST</td>
              <td>Friday by 8:00pm EST / 5:00pm PST</td>
            </tr>
            <tr>
              <td>Friday</td>
              <td>Same day by 8:00pm EST / 5:00pm PST</td>
              <td>Saturday by 10:00am EST / 7:00am PST</td>
              <td>Saturday by 3:00am EST / 12:00am PST</td>
              <td>
                Monday by 8:00pm EST / 5:00pm PST
                <br />
                <br />
                <strong>
                  If Saturday Delivery was selected: Saturday by 8:00pm EST /
                  5:00pm PST
                </strong>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Draw on</th>
              <th>
                If collected at TTS Miami{" "}
                {brand.id === "tts" ? "by" : "between 9:00am -"} 12:00pm EST
              </th>
              <th>
                If collected at TTS Northridge{" "}
                {brand.id === "tts" ? "by 12:00pm" : "between 10:00am - 1:15pm"}{" "}
                PST
              </th>
              <th>
                If collected at TTS Las Vegas
                {brand.id === "tts" && " (by appointment only)"}
              </th>
              <th>
                If collected in TTS Tampa, Orlando, Fort Lauderdale TTS Site
              </th>
              <th>If collected at a Non TTS site (ADF)</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Saturday</td>
              <td>Same day by 11:30pm EST / 8:30pm PST</td>
              <td>
                {brand.id === "tts"
                  ? "Same day by 8:30pm PST"
                  : "Monday by 1:30pm EST / 10:30am PST"}
              </td>
              <td>N/A - Closed</td>
              <td>N/A - Closed</td>
              <td>N/A - Closed</td>
            </tr>
          </tbody>
        </table>
      </div>
      <h2>Notes</h2>
      <p>
        <strong>1. </strong>This schedule indicates the availability of results
        based on your draw date.
      </p>
      <p>
        <strong>2.</strong> This schedule is representative of regular office
        days and without out-of-the-ordinary events.
      </p>
      <p>
        <strong>3.</strong> Results will be reported within one business day
        after collected at the estimated times listed above as long as no out-of
        the-ordinary events are experienced. In case out-of-the-ordinary events
        delay the receipt of samples or the performance of testing then results
        will be available at a later time or day, with an expectation of results
        being reported no later than 48 business hours after the time of
        collection.
      </p>
      <p>
        <strong>4.</strong> Samples collected outside Miami, Florida, both at{" "}
        {brand.shortName} and Non-{brand.shortName} sites are shipped and
        received via overnight air courier. These samples must be received the
        following day after collection by specific cut-off times in the morning
        for the schedule above to be applicable. Otherwise, the scheduled times
        of results availability will be extended as needed.
      </p>
      <p>
        <strong>5.</strong> Samples collected at Non {brand.shortName} sites on
        Friday are received at our lab on Monday unless Saturday Delivery is
        selected at an extra cost of $30.
      </p>
      <p>
        <strong>6.</strong> It is assumed that the contact info in your account
        is accurate. {brand.shortName} does reach out to inform of delays,
        out-of-range lab values, and issues that may affect you. An attempt will
        be made to reach you, but we are not to be held responsible if you do
        not check or receive your voicemails, emails, texts, or calls.
      </p>
      <p>
        <strong>7.</strong> Delayed & Positive Results: Please check our{" "}
        <Link href="/delayed-and-positive-results-policy">
          Delayed & Positive Results Policy
        </Link>
        .
      </p>
      <p>&nbsp;</p>
      <h2>Disclaimer</h2>
      <p>
        Please note that in case out-of-the-ordinary events, such as pick-up
        delays by Fedex or adverse weather conditions; as declared by the air
        courier, delay the delivery of samples for testing in Miami, Florida,
        the service guarantee of 48 hours and/or any expedited testing request
        chosen will not be enforceable. Therefore, refunds will not be
        applicable for any late test reporting due to out-of-the-ordinary events
        delaying the normal delivery of samples in Miami, Florida. These
        conditions will be subject to exception when the extension of the delay
        impairs our ability to perform testing on the samples received; in these
        instances, refunds will be made only for the price of the testing
        service that cannot be performed, and no refund will be made for the
        shipping fee. If you have questions about this statement, please send an
        e-mail to <a href={`mailto:${brand.email}`}>{brand.email}</a> with the
        subject line '{brand.shortName} Guarantee'.
      </p>
    </ContentPage>
  );
}
