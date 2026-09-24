import { useState } from 'react';
import { 
  Building2, 
  CheckCircle2, 
  AlertCircle, 
  Copy, 
  Check, 
  Save, 
  RefreshCw 
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { MetaSettings } from '@/types/database';

interface MetaSettingsModalProps {
  metaSettings: MetaSettings | null;
  onSettingsUpdated: () => void;
}

export const MetaSettingsModal: React.FC<MetaSettingsModalProps> = ({
  metaSettings,
  onSettingsUpdated,
}) => {
  const [wabaId, setWabaId] = useState(metaSettings?.waba_id || '');
  const [phoneNumberId, setPhoneNumberId] = useState(metaSettings?.phone_number_id || '');
  const [accessToken, setAccessToken] = useState(metaSettings?.access_token || '');
  const [verifyToken, setVerifyToken] = useState(metaSettings?.verify_token || 'livmore_meta_verify_2026');
  const [businessName, setBusinessName] = useState(metaSettings?.business_name || 'Livmore Realtors');

  const [isVerifying, setIsVerifying] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const webhookUrl = `${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/meta-webhook`;

  const copyToClipboard = (text: string, keyName: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(keyName);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleSaveSettings = async () => {
    setIsSaving(true);
    setStatusMessage(null);
    try {
      const { error } = await supabase
        .from('meta_settings')
        .update({
          waba_id: wabaId.trim() || null,
          phone_number_id: phoneNumberId.trim() || null,
          access_token: accessToken.trim() || null,
          verify_token: verifyToken.trim() || 'livmore_meta_verify_2026',
          business_name: businessName.trim() || 'Livmore Realtors',
          updated_at: new Date().toISOString(),
        })
        .eq('id', metaSettings?.id);

      if (error) throw error;
      onSettingsUpdated();
      setStatusMessage({ type: 'success', text: 'Settings saved successfully.' });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Error saving';
      setStatusMessage({ type: 'error', text: `Failed to save: ${msg}` });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTestConnection = async () => {
    if (!phoneNumberId.trim() || !accessToken.trim()) {
      setStatusMessage({ type: 'error', text: 'Please enter Phone Number ID and Permanent Access Token first.' });
      return;
    }

    setIsVerifying(true);
    setStatusMessage(null);

    try {
      // First save to database
      await supabase
        .from('meta_settings')
        .update({
          waba_id: wabaId.trim() || null,
          phone_number_id: phoneNumberId.trim() || null,
          access_token: accessToken.trim() || null,
          verify_token: verifyToken.trim() || 'livmore_meta_verify_2026',
          business_name: businessName.trim() || 'Livmore Realtors',
        })
        .eq('id', metaSettings?.id);

      // Call automation-api action test_connection
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://doucnsvarxdttarrxafg.supabase.co'}/functions/v1/automation-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          action: 'test_connection',
          phone_number_id: phoneNumberId.trim(),
          access_token: accessToken.trim(),
        }),
      });

      const resData = await res.json();

      if (!res.ok || !resData.success) {
        setStatusMessage({
          type: 'error',
          text: `Meta Connection Failed: ${resData.error || 'Check your Phone Number ID and Access Token.'}`,
        });
      } else {
        setStatusMessage({
          type: 'success',
          text: `Verified! Connected to Meta WhatsApp Phone: ${resData.details?.display_phone_number || phoneNumberId}`,
        });
        onSettingsUpdated();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Network error';
      setStatusMessage({ type: 'error', text: `Test connection error: ${msg}` });
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="w-full px-6 lg:px-10 py-8 space-y-8">
      
      {/* Top Banner */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 border border-primary/20 text-primary flex items-center justify-center">
            <Building2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-foreground">Meta WhatsApp Cloud API Configuration</h2>
            <p className="text-xs text-muted-foreground">Connect your Meta Developer WhatsApp App to start receiving and sending messages</p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          {metaSettings?.is_connected ? (
            <span className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-500 border border-emerald-500/20">
              <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              <span>Connected & Verified</span>
            </span>
          ) : (
            <span className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-400 border border-amber-500/20">
              <AlertCircle className="w-4 h-4 text-amber-400" />
              <span>Pending Connection</span>
            </span>
          )}
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-4 rounded-xl border text-xs font-medium flex items-center space-x-2.5 ${
            statusMessage.type === 'success'
              ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
              : 'bg-destructive/10 text-destructive border-destructive/20'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 text-destructive shrink-0" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Step 1: Webhook Callback Details for Meta Portal */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-4">
        <div className="flex items-center space-x-2">
          <span className="w-6 h-6 rounded-full bg-primary text-primary-foreground font-mono font-bold text-xs flex items-center justify-center">
            1
          </span>
          <h3 className="text-sm font-bold text-foreground">Your Live Webhook Endpoints for Meta</h3>
        </div>
        <p className="text-xs text-muted-foreground">
          Copy these values into your Meta Business App settings under <strong>WhatsApp → Configuration → Webhook</strong>.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          {/* Webhook Callback URL */}
          <div className="bg-muted/40 p-3.5 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold text-foreground uppercase tracking-wider font-mono">
                Callback URL
              </span>
              <button
                onClick={() => copyToClipboard(webhookUrl, 'url')}
                className="text-xs text-primary hover:underline font-bold flex items-center space-x-1 cursor-pointer"
              >
                {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'url' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <code className="text-xs font-mono text-muted-foreground break-all">{webhookUrl}</code>
          </div>

          {/* Verify Token */}
          <div className="bg-muted/40 p-3.5 rounded-xl border border-border">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold text-foreground uppercase tracking-wider font-mono">
                Verify Token
              </span>
              <button
                onClick={() => copyToClipboard(verifyToken, 'token')}
                className="text-xs text-primary hover:underline font-bold flex items-center space-x-1 cursor-pointer"
              >
                {copiedKey === 'token' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedKey === 'token' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
            <code className="text-xs font-mono text-muted-foreground break-all">{verifyToken}</code>
          </div>
        </div>
      </div>

      {/* Step 2: Meta App Credentials */}
      <div className="glass-panel border border-border bg-card/70 rounded-2xl p-6 shadow-sm space-y-5">
        <div className="flex items-center space-x-2">
          <span className="w-6 h-6 rounded-full bg-muted text-foreground font-mono font-bold text-xs flex items-center justify-center border border-border">
            2
          </span>
          <h3 className="text-sm font-bold text-foreground">Enter Your Meta API Credentials</h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              WhatsApp Business Account ID (WABA ID)
            </label>
            <input
              type="text"
              placeholder="e.g. 108392849182392"
              value={wabaId}
              onChange={(e) => setWabaId(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Phone Number ID
            </label>
            <input
              type="text"
              placeholder="e.g. 102938475619283"
              value={phoneNumberId}
              onChange={(e) => setPhoneNumberId(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Business Name
            </label>
            <input
              type="text"
              placeholder="e.g. Livmore Realtors"
              value={businessName}
              onChange={(e) => setBusinessName(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-foreground block mb-1">
              Webhook Verify Token
            </label>
            <input
              type="text"
              placeholder="e.g. livmore_meta_verify_2026"
              value={verifyToken}
              onChange={(e) => setVerifyToken(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
            />
          </div>
        </div>

        <div>
          <label className="text-xs font-semibold text-foreground block mb-1">
            Permanent System User Access Token
          </label>
          <input
            type="password"
            placeholder="EAABwz..."
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs font-mono text-foreground focus:outline-hidden focus:ring-1 focus:ring-primary/40 focus:border-primary/50"
          />
          <span className="text-[11px] text-muted-foreground mt-1 block">
            Generate a System User token with <code className="text-foreground font-mono">whatsapp_business_messaging</code> and <code className="text-foreground font-mono">whatsapp_business_management</code> permissions.
          </span>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-border">
          <button
            type="button"
            onClick={handleSaveSettings}
            disabled={isSaving}
            className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground text-xs font-bold rounded-lg transition-colors flex items-center space-x-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Draft'}</span>
          </button>

          <button
            type="button"
            onClick={handleTestConnection}
            disabled={isVerifying}
            className="px-5 py-2 bg-primary hover:brightness-110 text-primary-foreground text-xs font-bold rounded-lg shadow-sm transition-colors flex items-center space-x-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isVerifying ? 'animate-spin' : ''}`} />
            <span>{isVerifying ? 'Verifying with Meta...' : 'Verify & Connect Account'}</span>
          </button>
        </div>
      </div>

    </div>
  );
};
