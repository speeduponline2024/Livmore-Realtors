import * as XLSX from 'xlsx';
import { supabase } from '@/lib/supabase';
import type { CrmStage } from '@/types/database';

export interface RawLeadRow {
  name?: string;
  phone?: string;
  budget?: string;
  configuration?: string;
  location?: string;
  timeline?: string;
  source?: string;
  notes?: string;
  custom_variables?: Record<string, any>;
  [key: string]: any;
}

export interface ImportOptions {
  stageId?: string;
  duplicateMode: 'skip' | 'update';
  onProgress?: (processed: number, total: number) => void;
}

export interface ImportResult {
  totalRows: number;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  errors: Array<{ row: number; error: string; raw?: any }>;
}

export function getImportErrorMessage(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null && 'message' in error &&
      typeof error.message === 'string' && error.message.trim()) {
    return error.message;
  }
  return typeof error === 'string' && error.trim() ? error : fallback;
}

/**
 * Standardize phone number to digits only with country code
 */
export function normalizePhoneNumber(rawPhone: any): string {
  if (!rawPhone) return '';
  const input = String(rawPhone).trim().replace(/^p:\s*(?=\+)/i, '');
  if (!/^\+?[\d() .-]+$/.test(input)) return '';
  const digits = input.replace(/\D/g, '').replace(/^00/, '');
  if (digits.length < 10 || digits.length > 15) return '';
  // If 10 digits (typical Indian mobile), prepend 91
  if (digits.length === 10) {
    return `91${digits}`;
  }
  // If starts with 0 and is 11 digits
  if (digits.length === 11 && digits.startsWith('0')) {
    return `91${digits.slice(1)}`;
  }
  return digits;
}

/**
 * Parse an uploaded file (.xlsx, .xls, .csv) into standardized lead objects
 */
export const importFields = {
  name: ['name', 'fullname', 'leadname', 'customername', 'clientname'],
  phone: ['phone', 'mobile', 'phonenumber', 'mobilenumber', 'contact', 'whatsapp', 'whatsappnumber'],
  source: ['source', 'leadsource', 'channel', 'portal'],
  project: ['project', 'projectname', 'propertyinterest', 'propertyname', 'campaign'],
  property_type: ['propertytype', 'category'],
  configuration: ['bhk', 'configuration', 'config', 'unit'],
  location: ['location', 'city', 'preferredlocation', 'area'],
  budget: ['budget', 'price', 'budgetrange'],
  timeline: ['timeline', 'possession', 'timeframe'],
  enquiry_date: ['enquirydate', 'inquirydate', 'leaddate', 'createdat', 'date'],
  whatsapp_permission: ['whatsapppermission', 'whatsappoptin', 'whatsappconsent'],
  notes: ['notes', 'remark', 'remarks', 'comment'],
} as const;

export type LeadMapping = Partial<Record<keyof typeof importFields, string>>;
type SheetRow = Record<string, unknown>;

export function mapLeadRows(records: SheetRow[], mapping: LeadMapping): RawLeadRow[] {
  return records.map((row, index) => {
    const mapped = Object.fromEntries(Object.entries(mapping).map(([field, header]) => [
      field, header ? String(row[header] ?? '').trim() : '',
    ]));
    const { project, enquiry_date, whatsapp_permission, ...lead } = mapped;
    const permission = whatsapp_permission?.toLowerCase().replace(/[ -]/g, '_');
    const optIn = /^(yes|true|1|opted_in|allowed|consented)$/.test(permission || '');
    const optOut = /^(no|false|0|opted_out|denied|unsubscribed)$/.test(permission || '');
    return {
      ...lead,
      phone: normalizePhoneNumber(lead.phone),
      fileRow: index + 2,
      custom_variables: Object.fromEntries(Object.entries({
        project,
        enquiry_date,
        enquiry_source: lead.source,
        enquiry_property_type: lead.property_type || lead.configuration,
        whatsapp_permission: optOut ? 'opted_out' : optIn ? 'opted_in' : undefined,
      }).filter(([, value]) => value)),
    };
  });
}

export async function parseLeadFile(file: File) {
  const bytes = await file.arrayBuffer();
  let csvText: string | undefined;
  if (file.name.toLowerCase().endsWith('.csv')) {
    try {
      csvText = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      // Let SheetJS handle legacy encodings and UTF-16 files from Excel.
    }
  }
  const workbook = csvText === undefined
    ? XLSX.read(bytes, { type: 'array', raw: true })
    : XLSX.read(csvText, { type: 'string', raw: true });
  const worksheet = workbook.Sheets[workbook.SheetNames[0]];
  const records = worksheet ? XLSX.utils.sheet_to_json<SheetRow>(worksheet, { defval: '', raw: false }) : [];
  const headers = Object.keys(records[0] || {});
  const mapping: LeadMapping = {};
  for (const [field, aliases] of Object.entries(importFields)) {
    mapping[field as keyof LeadMapping] = headers.find(header =>
      (aliases as readonly string[]).includes(header.toLowerCase().trim().replace(/[\s_-]+/g, '')),
    ) || '';
  }
  return { records, headers, mapping, rows: mapLeadRows(records, mapping) };
}

/**
 * Execute unified lead import into Supabase contacts and crm_leads
 */
export async function executeLeadImport(
  rawRows: RawLeadRow[],
  options: ImportOptions,
  defaultStages: CrmStage[]
): Promise<ImportResult> {
  const result: ImportResult = {
    totalRows: rawRows.length,
    insertedCount: 0,
    updatedCount: 0,
    skippedCount: 0,
    errors: [],
  };

  const targetStageId = options.stageId || defaultStages[0]?.id;
  if (!targetStageId) {
    throw new Error('No default pipeline stage available. Please configure stages first.');
  }

  // Pre-fetch all existing phone numbers to avoid N+1 queries
  const validRows = rawRows.filter(r => r.phone && r.phone.length >= 10);
  const phones = Array.from(new Set(validRows.map(r => r.phone as string)));

  const existingContactsMap = new Map<string, any>();
  const existingLeadsMap = new Map<string, any>();
  for (let i = 0; i < phones.length; i += 75) {
    const { data: contactsData, error } = await supabase
      .from('contacts')
      .select('id, phone_number, name, custom_variables')
      .in('phone_number', phones.slice(i, i + 75));
    if (error) throw error;
    for (const contact of contactsData || []) existingContactsMap.set(contact.phone_number, contact);
    if (!contactsData?.length) continue;
    const { data: leadsData, error: leadLookupError } = await supabase
      .from('crm_leads')
      .select('id, contact_id, title, budget, configuration, preferred_location, timeline, source, property_type, custom_variables')
      .eq('is_archived', false)
      .order('created_at', { ascending: false })
      .in('contact_id', contactsData.map(contact => contact.id));
    if (leadLookupError) throw leadLookupError;
    for (const lead of leadsData || []) {
      if (!existingLeadsMap.has(lead.contact_id)) existingLeadsMap.set(lead.contact_id, lead);
    }
  }

  // Process rows in batches of 25
  const batchSize = 25;
  for (let i = 0; i < rawRows.length; i += batchSize) {
    const chunk = rawRows.slice(i, i + batchSize);

    for (let j = 0; j < chunk.length; j++) {
      const row = chunk[j];
      const rowIndex = row.fileRow || i + j + 2;

      if (!row.phone || row.phone.length < 10) {
        result.errors.push({
          row: rowIndex,
          error: 'Missing or invalid phone number (minimum 10 digits required).',
          raw: row,
        });
        continue;
      }

      try {
        const phone = row.phone;
        const name = row.name || `Lead +${phone}`;
        const existingContact = existingContactsMap.get(phone);

        if (existingContact) {
          const existingLead = existingLeadsMap.get(existingContact.id);
          const importedPermission = row.custom_variables?.whatsapp_permission;
          const existingPermission = existingContact.custom_variables?.whatsapp_permission;
          if (importedPermission === 'opted_out' || (importedPermission === 'opted_in' && existingPermission !== 'opted_out' && (!existingLead || options.duplicateMode === 'update'))) {
            const contactVariables = { ...existingContact.custom_variables, whatsapp_permission: importedPermission };
            const { error } = await supabase.from('contacts').update({ custom_variables: contactVariables }).eq('id', existingContact.id);
            if (error) throw error;
            existingContact.custom_variables = contactVariables;
          }
          if (existingLead && options.duplicateMode === 'skip') {
            result.skippedCount++;
            continue;
          }

          // Update existing lead
          if (existingLead) {
            const mergedCustom = {
              ...(existingLead.custom_variables || {}),
              ...(row.custom_variables || {}),
              ...(row.budget ? { budget: row.budget } : {}),
              ...(row.configuration ? { bhk: row.configuration } : {}),
              ...(row.location ? { location: row.location } : {}),
            };

            const fields = {
              title: row.name || existingLead.title,
              budget: row.budget || existingLead.budget,
              configuration: row.configuration || existingLead.configuration,
              preferred_location: row.location || existingLead.preferred_location,
              timeline: row.timeline || existingLead.timeline,
              property_type: row.property_type || existingLead.property_type,
              source: row.source || existingLead.source,
              custom_variables: mergedCustom,
              updated_at: new Date().toISOString(),
            };
            const { error } = await supabase
              .from('crm_leads')
              .update(fields)
              .eq('id', existingLead.id);
            if (error) throw error;
            Object.assign(existingLead, fields);

            result.updatedCount++;
          } else {
            // Contact exists but lead was missing -> create lead
            const { data: inserted, error } = await supabase
              .from('crm_leads')
              .insert({
                contact_id: existingContact.id,
                stage_id: targetStageId,
                title: name,
                budget: row.budget || null,
                configuration: row.configuration || null,
                property_type: row.property_type || null,
                preferred_location: row.location || null,
                timeline: row.timeline || null,
                source: row.source || 'Excel/CSV Import',
                custom_variables: row.custom_variables || {},
                position: 0,
              }).select().single();
            if (error) throw error;
            existingLeadsMap.set(existingContact.id, inserted);

            result.insertedCount++;
          }
        } else {
          // Create new contact
          const { data: newContact, error: ctError } = await supabase
            .from('contacts')
            .insert({
              phone_number: phone,
              name,
              custom_variables: row.custom_variables || {},
              last_message_at: new Date().toISOString(),
            })
            .select()
            .single();

          if (ctError) throw ctError;

          // Create new CRM lead
          const { data: newLead, error: ldError } = await supabase
            .from('crm_leads')
            .insert({
              contact_id: newContact.id,
              stage_id: targetStageId,
              title: name,
              budget: row.budget || null,
              configuration: row.configuration || null,
              property_type: row.property_type || null,
              preferred_location: row.location || null,
              timeline: row.timeline || null,
              source: row.source || 'Excel/CSV Import',
              custom_variables: row.custom_variables || {},
              position: 0,
            })
            .select()
            .single();

          existingContactsMap.set(phone, newContact);
          if (ldError) throw ldError;

          // Also insert initial note if provided
          if (row.notes) {
            await supabase.from('crm_notes').insert({
              lead_id: newLead.id,
              author_name: 'Lead Import',
              content: row.notes,
            });
          }

          existingContactsMap.set(phone, newContact);
          existingLeadsMap.set(newContact.id, newLead);
          result.insertedCount++;
        }
      } catch (err: unknown) {
        const msg = getImportErrorMessage(err, 'Could not save this row.');
        result.errors.push({
          row: rowIndex,
          error: msg,
          raw: row,
        });
      }
    }

    if (options.onProgress) {
      options.onProgress(Math.min(i + batchSize, rawRows.length), rawRows.length);
    }
  }

  return result;
}
