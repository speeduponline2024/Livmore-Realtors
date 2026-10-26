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

/**
 * Standardize phone number to digits only with country code
 */
export function normalizePhoneNumber(rawPhone: any): string {
  if (!rawPhone) return '';
  const digits = String(rawPhone).replace(/\D/g, '');
  if (!digits) return '';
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
export async function parseLeadFile(file: File): Promise<{ rows: RawLeadRow[]; headers: string[] }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        const jsonRows: Array<Record<string, any>> = XLSX.utils.sheet_to_json(worksheet, { defval: '' });
        if (!jsonRows || jsonRows.length === 0) {
          return resolve({ rows: [], headers: [] });
        }

        const rawHeaders = Object.keys(jsonRows[0] || {});

        const normalizedRows: RawLeadRow[] = jsonRows.map((row) => {
          const lead: RawLeadRow = {
            custom_variables: {},
          };

          for (const key of Object.keys(row)) {
            const lowerKey = key.toLowerCase().trim().replace(/[\s_-]+/g, '');
            const value = row[key] !== undefined && row[key] !== null ? String(row[key]).trim() : '';

            if (lowerKey === 'name' || lowerKey === 'fullname' || lowerKey === 'leadname' || lowerKey === 'customername' || lowerKey === 'clientname') {
              lead.name = value;
            } else if (lowerKey === 'phone' || lowerKey === 'mobile' || lowerKey === 'phonenumber' || lowerKey === 'mobilenumber' || lowerKey === 'contact' || lowerKey === 'whatsapp') {
              lead.phone = normalizePhoneNumber(value);
            } else if (lowerKey === 'budget' || lowerKey === 'price' || lowerKey === 'budgetrange') {
              lead.budget = value;
            } else if (lowerKey === 'bhk' || lowerKey === 'configuration' || lowerKey === 'config' || lowerKey === 'unit' || lowerKey === 'propertytype') {
              lead.configuration = value;
            } else if (lowerKey === 'location' || lowerKey === 'city' || lowerKey === 'preferredlocation' || lowerKey === 'area') {
              lead.location = value;
            } else if (lowerKey === 'timeline' || lowerKey === 'possession' || lowerKey === 'timeframe') {
              lead.timeline = value;
            } else if (lowerKey === 'source' || lowerKey === 'leadsource' || lowerKey === 'campaign' || lowerKey === 'channel') {
              lead.source = value;
            } else if (lowerKey === 'notes' || lowerKey === 'remark' || lowerKey === 'remarks' || lowerKey === 'comment') {
              lead.notes = value;
            } else {
              if (value && lead.custom_variables) {
                lead.custom_variables[key] = value;
              }
            }
          }

          if (!lead.name && lead.phone) {
            lead.name = `Lead +${lead.phone}`;
          }

          return lead;
        });

        resolve({ rows: normalizedRows, headers: rawHeaders });
      } catch (err) {
        reject(new Error(`Failed to parse file: ${err instanceof Error ? err.message : String(err)}`));
      }
    };

    reader.onerror = () => reject(new Error('File reading failed.'));
    reader.readAsArrayBuffer(file);
  });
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

  let existingContactsMap = new Map<string, any>();
  if (phones.length > 0) {
    const { data: contactsData } = await supabase
      .from('contacts')
      .select('id, phone_number, name, custom_variables')
      .in('phone_number', phones);

    if (contactsData) {
      for (const ct of contactsData) {
        existingContactsMap.set(ct.phone_number, ct);
      }
    }
  }

  let existingLeadsMap = new Map<string, any>();
  if (existingContactsMap.size > 0) {
    const contactIds = Array.from(existingContactsMap.values()).map(c => c.id);
    const { data: leadsData } = await supabase
      .from('crm_leads')
      .select('id, contact_id, stage_id, custom_variables')
      .in('contact_id', contactIds);

    if (leadsData) {
      for (const ld of leadsData) {
        existingLeadsMap.set(ld.contact_id, ld);
      }
    }
  }

  // Process rows in batches of 25
  const batchSize = 25;
  for (let i = 0; i < rawRows.length; i += batchSize) {
    const chunk = rawRows.slice(i, i + batchSize);

    for (let j = 0; j < chunk.length; j++) {
      const rowIndex = i + j + 1;
      const row = chunk[j];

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
          if (options.duplicateMode === 'skip') {
            result.skippedCount++;
            continue;
          }

          // Update existing lead
          const existingLead = existingLeadsMap.get(existingContact.id);
          if (existingLead) {
            const mergedCustom = {
              ...(existingLead.custom_variables || {}),
              ...(row.custom_variables || {}),
              ...(row.budget ? { budget: row.budget } : {}),
              ...(row.configuration ? { bhk: row.configuration } : {}),
              ...(row.location ? { location: row.location } : {}),
            };

            await supabase
              .from('crm_leads')
              .update({
                title: name,
                budget: row.budget || existingLead.budget,
                configuration: row.configuration || existingLead.configuration,
                preferred_location: row.location || existingLead.preferred_location,
                timeline: row.timeline || existingLead.timeline,
                source: row.source || existingLead.source,
                custom_variables: mergedCustom,
                updated_at: new Date().toISOString(),
              })
              .eq('id', existingLead.id);

            result.updatedCount++;
          } else {
            // Contact exists but lead was missing -> create lead
            await supabase
              .from('crm_leads')
              .insert({
                contact_id: existingContact.id,
                stage_id: targetStageId,
                title: name,
                budget: row.budget || null,
                configuration: row.configuration || null,
                preferred_location: row.location || null,
                timeline: row.timeline || null,
                source: row.source || 'Excel/CSV Import',
                custom_variables: row.custom_variables || {},
                position: 0,
              });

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
              preferred_location: row.location || null,
              timeline: row.timeline || null,
              source: row.source || 'Excel/CSV Import',
              custom_variables: row.custom_variables || {},
              position: 0,
            })
            .select()
            .single();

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
        const msg = err instanceof Error ? err.message : String(err);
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
