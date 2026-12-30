import {
  EQUIPMENT_CSV_HEADERS,
  EQUIPMENT_IMPORT_MAX_ROWS,
  equipmentCsvRowSchema,
  parseCsvTable,
  type EquipmentImportRow,
  type Json,
} from "@sharedlook/shared";
import { FileUp } from "lucide-react";
import { useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router";

import { BackBar } from "@/components/layout/BackBar";
import Screen from "@/components/layout/Screen";
import { Button } from "@/components/ui/button";
import { Note } from "@/components/ui/note";
import { useToast } from "@/components/ui/toast";
import { useAuth } from "@/hooks/use-auth";
import { errorText, useEquipmentMutations } from "@/hooks/use-project";

interface RowProblem {
  line: number; // 1-based line in the file, headers on line 1
  message: string;
}

interface Preview {
  fileName: string;
  valid: EquipmentImportRow[];
  problems: RowProblem[];
}

// CSV import: the browser reads and validates the file, shows what will
// happen, and only then calls import_equipment — all rows in one batch,
// all-or-nothing.
export default function ImportCsv() {
  const navigate = useNavigate();
  const params = useParams();
  const workspaceId = params["workspaceId"] ?? "";
  const projectId = params["projectId"] ?? "";
  const toast = useToast();
  const { memberships } = useAuth();
  const fileInput = useRef<HTMLInputElement>(null);

  const [preview, setPreview] = useState<Preview | null>(null);
  const [fileError, setFileError] = useState("");
  const { importRows } = useEquipmentMutations(workspaceId, projectId);

  const membership = memberships.find((m) => m.workspaceId === workspaceId);
  const canEdit =
    membership !== undefined &&
    (membership.role === "administrator" || membership.role === "manager");
  if (membership !== undefined && !canEdit) {
    return <Navigate to={`/w/${workspaceId}/p/${projectId}?tab=equipment`} replace />;
  }
  if (workspaceId === "" || projectId === "") return <Navigate to="/" replace />;

  const backToList = () =>
    navigate(`/w/${workspaceId}/p/${projectId}?tab=equipment`);

  async function handleFile(file: File) {
    setFileError("");
    setPreview(null);
    const table = parseCsvTable(await file.text());

    if (!table.headers.includes("tag") && !table.headers.includes("model")) {
      setFileError(
        "The first line must name the columns, and at least one of them must be tag or model.",
      );
      return;
    }
    if (table.rows.length === 0) {
      setFileError("The file has a header line but no rows.");
      return;
    }
    if (table.rows.length > EQUIPMENT_IMPORT_MAX_ROWS) {
      setFileError(
        `That's ${String(table.rows.length)} rows — an import is limited to ${String(EQUIPMENT_IMPORT_MAX_ROWS)}. Split the file.`,
      );
      return;
    }

    const valid: EquipmentImportRow[] = [];
    const problems: RowProblem[] = [];
    table.rows.forEach((raw, i) => {
      // Every known column becomes "", so the schema sees a complete row.
      const complete: Record<string, string> = {};
      for (const header of EQUIPMENT_CSV_HEADERS) complete[header] = raw[header] ?? "";
      const result = equipmentCsvRowSchema.safeParse(complete);
      if (result.success) {
        valid.push(result.data);
      } else {
        const issue = result.error.issues[0];
        const where = issue.path.length > 0 ? `${issue.path.join(".")}: ` : "";
        problems.push({ line: i + 2, message: `${where}${issue.message}` });
      }
    });
    setPreview({ fileName: file.name, valid, problems });
  }

  async function handleImport() {
    if (preview === null || preview.problems.length > 0) return;
    try {
      const { count } = await importRows.mutateAsync(
        preview.valid as unknown as Json[],
      );
      toast.show(`Imported ${String(count)} equipment item${count === 1 ? "" : "s"}.`);
      backToList();
    } catch (cause) {
      toast.show(errorText(cause));
    }
  }

  const ready = preview !== null && preview.problems.length === 0;

  return (
    <Screen
      width="wide"
      top={<BackBar onBack={backToList} />}
      footer={
        <Button
          className="w-full"
          disabled={!ready || importRows.isPending}
          onClick={() => void handleImport()}
        >
          {importRows.isPending
            ? "Importing…"
            : ready
              ? `Import ${String(preview.valid.length)} item${preview.valid.length === 1 ? "" : "s"}`
              : "Import"}
        </Button>
      }
    >
      <p className="text-overline text-grey">Equipment</p>
      <h1 className="mt-1 text-display text-ink">Import from CSV</h1>
      <p className="mt-2 text-body-lg text-body">
        The first line names the columns. Recognised names:{" "}
        {EQUIPMENT_CSV_HEADERS.join(", ")}. Prices are dollars and stay
        internal. Up to {EQUIPMENT_IMPORT_MAX_ROWS} rows.
      </p>

      <input
        ref={fileInput}
        type="file"
        accept=".csv,text/csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file !== undefined) void handleFile(file);
          e.target.value = "";
        }}
      />
      <Button
        variant="secondary"
        className="mt-6 w-full"
        onClick={() => fileInput.current?.click()}
      >
        <FileUp strokeWidth={1.75} />
        {preview === null ? "Choose a CSV file" : "Choose a different file"}
      </Button>

      {fileError !== "" && (
        <div className="mt-4">
          <Note tone="error">{fileError}</Note>
        </div>
      )}

      {preview !== null && (
        <div className="mt-6 pb-4">
          <p className="text-label text-ink">{preview.fileName}</p>
          <p className="mt-1 text-secondary text-grey">
            {preview.valid.length + preview.problems.length} rows —{" "}
            {preview.valid.length} ready
            {preview.problems.length > 0 &&
              `, ${String(preview.problems.length)} with problems`}
            .
          </p>

          {preview.problems.length > 0 && (
            <div className="mt-4">
              <Note tone="error">
                Fix these lines in the file, then choose it again — the import
                is all-or-nothing.
              </Note>
              <ul className="mt-3 flex flex-col gap-1.5">
                {preview.problems.slice(0, 20).map((p) => (
                  <li key={p.line} className="text-secondary text-on-error">
                    Line {p.line} — {p.message}
                  </li>
                ))}
                {preview.problems.length > 20 && (
                  <li className="text-secondary text-grey">
                    …and {preview.problems.length - 20} more.
                  </li>
                )}
              </ul>
            </div>
          )}

          {preview.valid.length > 0 && (
            <div className="mt-4 overflow-x-auto rounded-xl border border-line bg-surface">
              <table className="w-full min-w-[480px] text-left text-secondary">
                <thead>
                  <tr className="border-b border-line text-caption text-grey">
                    <th className="px-3 py-2 font-medium">Tag</th>
                    <th className="px-3 py-2 font-medium">Manufacturer</th>
                    <th className="px-3 py-2 font-medium">Model</th>
                    <th className="px-3 py-2 font-medium">Serial</th>
                    <th className="px-3 py-2 font-medium">Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.valid.slice(0, 8).map((row, i) => (
                    <tr key={i} className="border-b border-line text-ink last:border-b-0">
                      <td className="px-3 py-2">{row.tag ?? "—"}</td>
                      <td className="px-3 py-2">{row.manufacturer ?? "—"}</td>
                      <td className="px-3 py-2">{row.model ?? "—"}</td>
                      <td className="px-3 py-2">{row.serial_number ?? "—"}</td>
                      <td className="px-3 py-2">{row.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {preview.valid.length > 8 && (
                <p className="px-3 py-2 text-caption text-grey">
                  …and {preview.valid.length - 8} more rows.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </Screen>
  );
}
