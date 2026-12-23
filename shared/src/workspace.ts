import { z } from "zod";

// ---------------------------------------------------------------------------
// Workspace onboarding: the lists the create_workspace database function
// validates against, plus the activate-workspace request/response shapes.
// The database is the authority; these exist so the web can show the same
// choices and the api can validate before calling the database.

// The 50 US states plus DC, as the two-letter codes create_workspace accepts.
export const US_STATES: ReadonlyArray<{ code: string; name: string }> = [
  { code: "AL", name: "Alabama" },
  { code: "AK", name: "Alaska" },
  { code: "AZ", name: "Arizona" },
  { code: "AR", name: "Arkansas" },
  { code: "CA", name: "California" },
  { code: "CO", name: "Colorado" },
  { code: "CT", name: "Connecticut" },
  { code: "DE", name: "Delaware" },
  { code: "DC", name: "District of Columbia" },
  { code: "FL", name: "Florida" },
  { code: "GA", name: "Georgia" },
  { code: "HI", name: "Hawaii" },
  { code: "ID", name: "Idaho" },
  { code: "IL", name: "Illinois" },
  { code: "IN", name: "Indiana" },
  { code: "IA", name: "Iowa" },
  { code: "KS", name: "Kansas" },
  { code: "KY", name: "Kentucky" },
  { code: "LA", name: "Louisiana" },
  { code: "ME", name: "Maine" },
  { code: "MD", name: "Maryland" },
  { code: "MA", name: "Massachusetts" },
  { code: "MI", name: "Michigan" },
  { code: "MN", name: "Minnesota" },
  { code: "MS", name: "Mississippi" },
  { code: "MO", name: "Missouri" },
  { code: "MT", name: "Montana" },
  { code: "NE", name: "Nebraska" },
  { code: "NV", name: "Nevada" },
  { code: "NH", name: "New Hampshire" },
  { code: "NJ", name: "New Jersey" },
  { code: "NM", name: "New Mexico" },
  { code: "NY", name: "New York" },
  { code: "NC", name: "North Carolina" },
  { code: "ND", name: "North Dakota" },
  { code: "OH", name: "Ohio" },
  { code: "OK", name: "Oklahoma" },
  { code: "OR", name: "Oregon" },
  { code: "PA", name: "Pennsylvania" },
  { code: "RI", name: "Rhode Island" },
  { code: "SC", name: "South Carolina" },
  { code: "SD", name: "South Dakota" },
  { code: "TN", name: "Tennessee" },
  { code: "TX", name: "Texas" },
  { code: "UT", name: "Utah" },
  { code: "VT", name: "Vermont" },
  { code: "VA", name: "Virginia" },
  { code: "WA", name: "Washington" },
  { code: "WV", name: "West Virginia" },
  { code: "WI", name: "Wisconsin" },
  { code: "WY", name: "Wyoming" },
];

// Labels exactly as the onboarding screen shows them; values exactly as
// create_workspace accepts them.
export const BUSINESS_ACTIVITIES: ReadonlyArray<{
  value: string;
  label: string;
}> = [
  { value: "manufacture", label: "Manufacture equipment or supplies" },
  { value: "sell_supply", label: "Sell and supply equipment or supplies" },
  { value: "distribute", label: "Distribute equipment or supplies" },
  { value: "represent", label: "Represent manufacturers" },
  { value: "design_specify", label: "Design and specify foodservice facilities" },
  { value: "install", label: "Install equipment" },
  { value: "service", label: "Service and maintain equipment" },
  { value: "operate", label: "Operate foodservice facilities" },
  { value: "other", label: "Other" },
];

// ---------------------------------------------------------------------------
// POST /workspaces/:id/activate

// Loose on purpose: the code is normalized and hashed before the database
// decides. Any shape problem gets the same answer as a wrong code, so the
// response never hints at what a real code looks like.
export const activateWorkspaceBodySchema = z.object({
  code: z.string().min(1).max(100),
});

export type ActivateWorkspaceBody = z.infer<typeof activateWorkspaceBodySchema>;

export const activateWorkspaceResponseSchema = z.object({
  ok: z.literal(true),
});

export type ActivateWorkspaceResponse = z.infer<
  typeof activateWorkspaceResponseSchema
>;
