import { FileUp, Package, Plus } from "lucide-react";
import { useNavigate } from "react-router";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ItemCard } from "@/components/ui/item-card";
import { useEquipment } from "@/hooks/use-project";

// The equipment list (Figma A4): tag and model up front, details on the
// record page. Internal prices live on the record page, for administrators
// and the project's managers only.
export default function EquipmentTab({
  workspaceId,
  projectId,
  canEdit,
}: {
  workspaceId: string;
  projectId: string;
  canEdit: boolean;
}) {
  const navigate = useNavigate();
  const equipmentQuery = useEquipment(projectId);
  const equipment = equipmentQuery.data ?? [];

  const addButton = canEdit ? (
    <div className="flex flex-col gap-2.5">
      <Button
        variant="secondary"
        className="w-full"
        onClick={() => navigate(`/w/${workspaceId}/p/${projectId}/equipment/new`)}
      >
        <Plus strokeWidth={2} />
        Add equipment
      </Button>
      <Button
        variant="ghost"
        className="w-full"
        onClick={() =>
          navigate(`/w/${workspaceId}/p/${projectId}/equipment/import`)
        }
      >
        <FileUp strokeWidth={1.75} />
        Import from CSV
      </Button>
    </div>
  ) : null;

  return (
    <div className="flex flex-col gap-3">
      {equipmentQuery.isPending ? (
        <p className="text-secondary text-grey">Loading equipment…</p>
      ) : equipment.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No equipment yet"
          hint={
            canEdit
              ? "Add each piece by hand, or import the whole list from a CSV."
              : "The project's equipment list shows up here."
          }
          action={addButton}
        />
      ) : (
        <>
          {equipment.map((item) => {
            const title =
              item.tag !== null && item.tag !== ""
                ? item.tag
                : (item.model ?? item.description ?? "Equipment");
            const caption = [
              [item.manufacturer, item.model].filter(Boolean).join(" "),
              item.serial_number !== null ? `SN ${item.serial_number}` : null,
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <ItemCard
                key={item.id}
                title={title}
                caption={caption === "" ? undefined : caption}
                trailing={
                  item.quantity > 1 ? (
                    <Badge tone="neutral">×{item.quantity}</Badge>
                  ) : undefined
                }
                chevron
                onClick={() =>
                  navigate(
                    `/w/${workspaceId}/p/${projectId}/equipment/${item.id}`,
                  )
                }
              />
            );
          })}
          {addButton}
        </>
      )}
    </div>
  );
}
