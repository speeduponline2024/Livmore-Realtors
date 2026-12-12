import { useEffect, useMemo, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import { callAutomationApi, SUPABASE_ANON_KEY, SUPABASE_URL } from '@/lib/supabase';
import type { CrmLead, WhatsAppTemplate } from '@/types/database';

type SendResult = { lead: string; status: 'accepted' | 'skipped' | 'error'; detail?: string };

export function BroadcastModal({ leads, onClose }: { leads: CrmLead[]; onClose: () => void }) {
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [templateKey, setTemplateKey] = useState('');
  const [campaign, setCampaign] = useState('');
  const [source, setSource] = useState('');
  const [project, setProject] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [results, setResults] = useState<SendResult[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    void callAutomationApi({ action: 'get_templates' }).then(result => {
      if (!mounted) return;
      if (result.success) setTemplates((result.data?.templates || []).filter((item: WhatsAppTemplate) => item.status === 'APPROVED'));
      else setError(result.error || 'Unable to load approved WhatsApp templates.');
    });
    return () => { mounted = false; };
  }, []);

  const eligible = useMemo(() => leads.filter(lead =>
    lead.contact?.custom_variables?.whatsapp_permission === 'opted_in' &&
    lead.custom_variables?.whatsapp_permission !== 'opted_out' &&
    lead.custom_variables?.disable_followup !== true &&
    !/^(do[-_]not[-_]contact|opted[-_]out|lost|converted|closed[-_]won)$/.test(lead.stage?.slug || ''),
  ), [leads]);
  const sources = [...new Set(eligible.map(lead => lead.source || '').filter(Boolean))];
  const projects = [...new Set(eligible.map(lead => String(lead.custom_variables?.project || '')).filter(Boolean))];
  const candidates = eligible.filter(lead =>
    (!source || lead.source === source) && (!project || lead.custom_variables?.project === project),
  );
  const selectedLeads = candidates.filter(lead => selected.has(lead.id));
  const template = templates.find(option => `${option.name}:${option.language}` === templateKey);
  const choiceChanged = () => setConfirmed(false);

  async function send() {
    if (busy || !template || !selectedLeads.length || !confirmed) return;
    setBusy(true);
    setError('');
    setResults([]);
    const operator = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { storageKey: 'livmore-broadcast-operator', persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    try {
      const login = await operator.auth.signInWithPassword({ email: email.trim(), password });
      setPassword('');
      if (login.error) throw new Error(login.error.message);
      for (const lead of selectedLeads) {
        const { data, error: sendError } = await operator.functions.invoke('automation-api', {
          body: {
            action: 'broadcast_template',
            campaign: campaign.trim(),
            lead_id: lead.id,
            template_name: template.name,
            language_code: template.language,
            confirmed: true,
          },
        });
        const response = sendError?.context instanceof Response ? sendError.context : null;
        const issue = response ? await response.json().catch(() => null) : null;
        const detail = issue?.error || sendError?.message || data?.error;
        if (response?.status === 401 || response?.status === 403) {
          throw new Error(detail || 'This account is not authorized to send broadcasts.');
        }
        const status = detail ? 'error' : data?.skipped_duplicate ? 'skipped' : 'accepted';
        setResults(previous => [...previous, { lead: lead.title, status, detail }]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Broadcast was interrupted.');
    } finally {
      setConfirmed(false);
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4">
      <section role="dialog" aria-modal="true" aria-labelledby="broadcast-title"
        className="bg-card text-foreground border border-border rounded-2xl p-5 w-full max-w-3xl max-h-[90vh] overflow-auto space-y-4">
        <div className="flex justify-between gap-4">
          <h2 id="broadcast-title" className="text-lg font-semibold">WhatsApp broadcast</h2>
          <button type="button" onClick={onClose} disabled={busy} className="text-sm underline disabled:opacity-50">Close</button>
        </div>
        <p className="text-xs text-muted-foreground">{eligible.length} of {leads.length} filtered CRM leads have WhatsApp opt-in and an eligible status.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <fieldset disabled={busy} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <label className="grid gap-1">Source
              <select className="border rounded p-2 bg-background" value={source} onChange={e => { setSource(e.target.value); setSelected(new Set()); choiceChanged(); }}>
                <option value="">All sources</option>{sources.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
            <label className="grid gap-1">Project
              <select className="border rounded p-2 bg-background" value={project} onChange={e => { setProject(e.target.value); setSelected(new Set()); choiceChanged(); }}>
                <option value="">All projects</option>{projects.map(value => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>
          {candidates.length > 0 && <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selectedLeads.length === candidates.length} onChange={e => {
              setSelected(e.target.checked ? new Set(candidates.map(lead => lead.id)) : new Set()); choiceChanged();
            }} /> Select all {candidates.length} matching leads
          </label>}
          <div className="max-h-40 overflow-y-auto divide-y divide-border text-xs">
            {candidates.map(lead => <label key={lead.id} className="flex items-center gap-2 py-1.5">
              <input type="checkbox" checked={selected.has(lead.id)} onChange={e => {
                const next = new Set(selected);
                if (e.target.checked) next.add(lead.id);
                else next.delete(lead.id);
                setSelected(next);
                choiceChanged();
              }} /> {lead.title} · +{lead.contact?.phone_number}
            </label>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <label className="grid gap-1">Campaign code
              <input className="border rounded p-2 bg-background" placeholder="november-enquiries" value={campaign}
                onChange={e => { setCampaign(e.target.value); choiceChanged(); }} />
            </label>
            <label className="grid gap-1">Approved template
              <select aria-label="Approved template" className="border rounded p-2 bg-background" value={templateKey} onChange={e => { setTemplateKey(e.target.value); choiceChanged(); }}>
                <option value="">Choose a WhatsApp template</option>
                {templates.map(option => <option key={`${option.name}:${option.language}`} value={`${option.name}:${option.language}`}>
                  {option.name} ({option.language})
                </option>)}
              </select>
            </label>
          </div>
          {template && <p className="text-xs whitespace-pre-wrap p-3 rounded-lg bg-muted">{template.components.find(item => item.type === 'BODY')?.text}</p>}
          <div className="grid gap-3 sm:grid-cols-2 text-sm">
            <label className="grid gap-1">Broadcast operator email
              <input className="border rounded p-2 bg-background" type="email" value={email} onChange={e => setEmail(e.target.value)} />
            </label>
            <label className="grid gap-1">Operator password
              <input className="border rounded p-2 bg-background" type="password" value={password} onChange={e => setPassword(e.target.value)} />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">Reuse the campaign code if you resume this broadcast. Keep this window open during sending.</p>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            I reviewed this template and the {selectedLeads.length} selected recipients.
          </label>
          <button type="button" className="bg-primary text-primary-foreground px-4 py-2 rounded-lg text-sm disabled:opacity-50"
            disabled={!confirmed || !selectedLeads.length || !template || !email || !password || !/^[a-z0-9][a-z0-9-]{2,63}$/i.test(campaign.trim())}
            onClick={send}>
            {busy ? `Sending (${results.length}/${selectedLeads.length})` : `Send to ${selectedLeads.length} leads`}
          </button>
        </fieldset>
        {results.length > 0 && <div aria-live="polite" className="text-xs">
          <p className="font-semibold">{results.filter(result => result.status === 'accepted').length} accepted by Meta · {results.filter(result => result.status === 'skipped').length} already sent · {results.filter(result => result.status === 'error').length} need review</p>
          <ul className="max-h-28 overflow-auto">
            {results.filter(result => result.detail).map((result, index) => <li key={index}>{result.lead} · {result.detail}</li>)}
          </ul>
        </div>}
      </section>
    </div>
  );
}
