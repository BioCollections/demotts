import { brand } from "@/brand";
import { mapsUrl, telHref, type Office } from "@/data/offices";

/** One office with address, phone, email and hours. Used on Contact Us and Locations. */
export function OfficeCard({ office }: { office: Office }) {
  return (
    <li className="rounded-lg border border-border bg-surface p-6">
      <h2 className="text-lg font-semibold tracking-tight">{office.name}</h2>
      <address className="mt-3 space-y-1 text-sm not-italic">
        <a
          href={mapsUrl(office)}
          target="_blank"
          rel="noreferrer"
          className="block text-muted hover:text-brand"
        >
          {office.addressLines.map((line) => (
            <span key={line} className="block">
              {line}
            </span>
          ))}
        </a>
        <a href={telHref(office.phone)} className="block font-medium hover:text-brand">
          {office.phone}
        </a>
        {office.fax && <span className="block text-muted">Fax: {office.fax}</span>}
        <a href={`mailto:${brand.email}`} className="block text-brand hover:text-brand-strong">
          {brand.email}
        </a>
      </address>
      {office.hours && (
        <>
          <h3 className="mt-5 text-sm font-semibold">Office Hours</h3>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-muted">
            {office.hours.map((row) => (
              <div key={row.days} className="contents">
                <dt>{row.days}</dt>
                <dd>{row.time}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </li>
  );
}
