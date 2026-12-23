import type { PlatformAuditRow } from "@sharedlook/shared";
import { useQuery } from "@tanstack/react-query";

import { apiGet } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PageTitle, QueryGate, Table, Td } from "./shared";

function detailsText(details: unknown): string {
  if (details === null || details === undefined) return "—";
  const text = JSON.stringify(details);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

export default function PlatformAudit() {
  const query = useQuery({
    queryKey: ["platform", "audit"],
    queryFn: () => apiGet<PlatformAuditRow[]>("/platform/audit"),
  });

  return (
    <>
      <PageTitle>Audit log</PageTitle>
      <p className="mt-1 text-secondary text-grey">
        The latest 200 entries, newest first. Audit rows can never be changed
        or deleted.
      </p>

      <QueryGate query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="mt-6 text-secondary text-grey">Nothing yet.</p>
          ) : (
            <Table head={["When", "Action", "Actor", "Workspace", "Details"]}>
              {rows.map((entry) => (
                <tr key={entry.id}>
                  <Td className="whitespace-nowrap">
                    {formatDateTime(entry.occurredAt)}
                  </Td>
                  <Td className="whitespace-nowrap font-medium text-ink">
                    {entry.action}
                  </Td>
                  <Td className="whitespace-nowrap">
                    {entry.actorKind ?? "—"}
                  </Td>
                  <Td>
                    <span className="font-mono text-caption">
                      {entry.workspaceId ?? "—"}
                    </span>
                  </Td>
                  <Td>
                    <span className="font-mono text-caption break-all">
                      {detailsText(entry.details)}
                    </span>
                  </Td>
                </tr>
              ))}
            </Table>
          )
        }
      </QueryGate>
    </>
  );
}
