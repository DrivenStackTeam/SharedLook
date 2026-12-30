-- The four global checklist templates (workspace_id null) every workspace
-- starts from: GC site readiness, equipment install, startup and test, and
-- handoff review. The steps are realistic commercial-kitchen checks but still
-- sample content — each description says so until the client sends the real
-- ones. Dealers copy a template into a stage and edit the copy; editing the
-- template later never changes existing stages.

do $$
declare
  v_tpl uuid;
begin
  -- -------------------------------------------------------------------------
  insert into public.checklist_templates (workspace_id, name, stage_kind, description)
  values (null, 'GC site readiness', 'site_readiness',
          'What the general contractor confirms before equipment can be installed. Sample — replace with client-approved steps.')
  returning id into v_tpl;

  insert into public.checklist_template_items (template_id, position, text, help_text, requires_photo) values
    (v_tpl, 1,  'Dedicated 208 V circuit installed within 6 ft of the condensing unit location',
     'Breaker sized per the spec sheet and labeled in the panel.', true),
    (v_tpl, 2,  'Floor level and sloped to the drain no more than 1/4 in over 10 ft',
     'Photo with the level or laser reading visible.', true),
    (v_tpl, 3,  'Floor drain installed and clear at the walk-in location',
     null, true),
    (v_tpl, 4,  'Wall blocking installed for shelving and equipment anchors',
     null, false),
    (v_tpl, 5,  'Clear path from dock to install area with doorways at least 36 in wide',
     'Measure the tightest doorway and corner on the route.', false),
    (v_tpl, 6,  'Water line stubbed out with a shutoff valve at the equipment location',
     null, true),
    (v_tpl, 7,  'Grease duct and hood rough-in complete and inspected',
     null, false),
    (v_tpl, 8,  'Site power energized and breakers labeled',
     'Photo of the labeled panel.', true),
    (v_tpl, 9,  'Room dry, dust controlled and lockable for equipment storage',
     null, false),
    (v_tpl, 10, 'GC site contact posted with an after-hours phone number',
     null, false);

  -- -------------------------------------------------------------------------
  insert into public.checklist_templates (workspace_id, name, stage_kind, description)
  values (null, 'Equipment install', 'install',
          'Receiving and setting the equipment. Sample — replace with client-approved steps.')
  returning id into v_tpl;

  insert into public.checklist_template_items (template_id, position, text, help_text, requires_photo) values
    (v_tpl, 1,  'All crates received and checked against the packing list',
     'Note shortages on the delivery receipt before the driver leaves.', true),
    (v_tpl, 2,  'Any shipping damage photographed before uncrating',
     'Skip the photo only if nothing is damaged.', true),
    (v_tpl, 3,  'Equipment set in place per the plan drawing', null, false),
    (v_tpl, 4,  'Walk-in panels locked and sealed; ceiling panels aligned',
     null, true),
    (v_tpl, 5,  'Door sweep and door heater wire installed and seated', null, false),
    (v_tpl, 6,  'Refrigeration lines run, insulated and pressure-tested',
     'Record the test pressure and hold time.', true),
    (v_tpl, 7,  'Condensate drain run with heat tape where it crosses the freezer',
     null, false),
    (v_tpl, 8,  'Electrical connections made and torqued to the nameplate spec',
     null, false),
    (v_tpl, 9,  'Serial number recorded for every unit',
     'Photo of each nameplate.', true),
    (v_tpl, 10, 'Work area cleaned; crating and debris removed', null, false);

  -- -------------------------------------------------------------------------
  insert into public.checklist_templates (workspace_id, name, stage_kind, description)
  values (null, 'Startup and test', 'startup_test',
          'First power-on and performance checks. Sample — replace with client-approved steps.')
  returning id into v_tpl;

  insert into public.checklist_template_items (template_id, position, text, help_text, requires_photo) values
    (v_tpl, 1, 'Compressor starts and runs without unusual noise or vibration',
     null, false),
    (v_tpl, 2, 'Compressor amp draw recorded at startup',
     'Photo of the meter reading next to the nameplate.', true),
    (v_tpl, 3, 'Refrigerant charge verified: sight glass clear, superheat in range',
     null, false),
    (v_tpl, 4, 'Box pulls down to set point within the expected time',
     'Photo of the thermometer at set point.', true),
    (v_tpl, 5, 'Thermostat calibrated and the set point verified', null, false),
    (v_tpl, 6, 'Defrost cycle runs and terminates correctly', null, false),
    (v_tpl, 7, 'Door gaskets seal around the full frame',
     'Paper-strip test at top, sides and bottom.', false),
    (v_tpl, 8, 'Condensate drains without pooling', null, true),
    (v_tpl, 9, 'Temperature alarms or monitoring connected and tested', null, false);

  -- -------------------------------------------------------------------------
  insert into public.checklist_templates (workspace_id, name, stage_kind, description)
  values (null, 'Handoff review', 'handoff',
          'The walkthrough with the operator before handoff. Sample — replace with client-approved steps.')
  returning id into v_tpl;

  insert into public.checklist_template_items (template_id, position, text, help_text, requires_photo) values
    (v_tpl, 1, 'Operator walked through daily operation and cleaning', null, false),
    (v_tpl, 2, 'Temperature log routine shown and explained', null, false),
    (v_tpl, 3, 'Warranty terms and start date reviewed with the operator', null, false),
    (v_tpl, 4, 'Service contact card posted on or near the unit', null, true),
    (v_tpl, 5, 'Manuals and spec sheets handed over', null, false),
    (v_tpl, 6, 'Spare and wear parts list reviewed', null, false),
    (v_tpl, 7, 'Final installed condition photographed', null, true),
    (v_tpl, 8, 'Operator questions answered and noted', null, false);
end;
$$;
