import type { PlatformWorkspaceRow } from "@sharedlook/shared";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { apiGet } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { PageTitle, QueryGate, StatusBadge, Table, Td } from "./shared";

export default function PlatformWorkspaces() {
  const [search, setSearch] = useState("");

  const query = useQuery({
    queryKey: ["platform", "workspaces", search],
    queryFn: () =>
      apiGet<PlatformWorkspaceRow[]>(
        `/platform/workspaces${search === "" ? "" : `?search=${encodeURIComponent(search)}`}`,
      ),
  });

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <PageTitle>Workspaces</PageTitle>
        <label className="flex h-10 w-72 items-center gap-2 rounded-lg border border-field bg-surface px-3 focus-within:border-deep-green focus-within:shadow-focus-ring">
          <Search size={18} strokeWidth={1.75} className="shrink-0 text-grey" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name"
            className="min-w-0 flex-1 bg-transparent text-secondary text-ink outline-none placeholder:text-placeholder"
          />
        </label>
      </div>

      <QueryGate query={query}>
        {(rows) =>
          rows.length === 0 ? (
            <p className="mt-6 text-secondary text-grey">No workspaces found.</p>
          ) : (
            <Table
              head={["Name", "State", "Status", "Plan", "Members", "Owner", "Created"]}
            >
              {rows.map((w) => (
                <tr key={w.id} className="hover:bg-selected">
                  <Td>
                    <Link
                      to={w.id}
                      className="font-medium text-ink underline-offset-2 hover:underline"
                    >
                      {w.name}
                    </Link>
                  </Td>
                  <Td>{w.state ?? "—"}</Td>
                  <Td>
                    <StatusBadge status={w.status} />
                  </Td>
                  <Td>{w.plan ?? "—"}</Td>
                  <Td>{w.memberCount}</Td>
                  <Td>{w.ownerEmail ?? "—"}</Td>
                  <Td className="whitespace-nowrap">{formatDateTime(w.createdAt)}</Td>
                </tr>
              ))}
            </Table>
          )
        }
      </QueryGate>
    </>
  );
}
