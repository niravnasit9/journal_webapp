import { useState, useEffect } from "react";
import toast from "react-hot-toast";
import { useTierTheme } from "@/hooks/useTierTheme";
import { AccountDoc, PropFirmDoc } from "@/lib/firebase/schema";
import { doc, updateDoc, collection, getDocs, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase/config";

interface EditAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  account: AccountDoc | null;
  onUpdated: () => void;
}

export default function EditAccountModal({ isOpen, onClose, account, onUpdated }: EditAccountModalProps) {
  const [loading, setLoading] = useState(false);
  const theme = useTierTheme();
  const [propFirms, setPropFirms] = useState<PropFirmDoc[]>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string>("none");
  const [selectedSize, setSelectedSize] = useState<string>("none");
  const [selectedPhaseId, setSelectedPhaseId] = useState<string>("none");

  const [formData, setFormData] = useState({
    label: "",
    prop_firm: "",
    account_type: "Real",
    market_type: "GLOBAL" as "GLOBAL" | "DOMESTIC",
    currency: "USD" as "USD" | "INR",
    initial_balance: "0",
  });

  useEffect(() => {
    if (account) {
      setFormData({
        label: account.label,
        prop_firm: account.prop_firm || "",
        account_type: account.account_type || "Real",
        market_type: account.market_type || "GLOBAL",
        currency: account.currency || "USD",
        initial_balance: String(account.initial_balance ?? 0),
      });
      
      if (account.prop_firm && account.prop_plan_name && propFirms.length > 0) {
        const firm = propFirms.find(f => f.name === account.prop_firm);
        const plan = firm?.plans?.find(p => (p.program_name || p.name) === account.prop_plan_name && p.phase_name === (account.prop_plan_phase || undefined) && p.account_size === account.initial_balance);
        if (plan) {
          setSelectedProgramId(plan.program_id);
          setSelectedSize(plan.account_size.toString());
          setSelectedPhaseId(plan.phase_id || "none");
        }
      }
    }
  }, [account, propFirms]);

  useEffect(() => {
    const fetchFirms = async () => {
      try {
        const snap = await getDocs(query(collection(db, "prop_firms"), where("is_active", "==", true)));
        const firms = snap.docs.map(d => ({ ...d.data(), id: d.id } as PropFirmDoc));
        firms.sort((a, b) => {
          if (a.is_popular !== b.is_popular) return a.is_popular ? -1 : 1;
          return (a.display_order || 0) - (b.display_order || 0);
        });
        setPropFirms(firms);
      } catch (e) {
        console.error("Error fetching prop firms:", e);
      }
    };
    if (isOpen) fetchFirms();
  }, [isOpen]);

  // Reset selections when firm changes manually by the user
  useEffect(() => {
    if (formData.prop_firm && account && formData.prop_firm !== account.prop_firm) {
      setSelectedProgramId("none");
      setSelectedSize("none");
      setSelectedPhaseId("none");
    }
  }, [formData.prop_firm, account]);

  // Handle market type changes
  useEffect(() => {
    if (formData.market_type === "DOMESTIC") {
      setFormData(prev => ({
        ...prev,
        currency: "INR",
        prop_firm: ""
      }));
    }
  }, [formData.market_type]);

  useEffect(() => {
    if (selectedProgramId !== "none" && (!account || (account && selectedProgramId !== account.prop_plan_name))) {
      setSelectedSize("none");
      setSelectedPhaseId("none");
    }
  }, [selectedProgramId, account]);

  useEffect(() => {
    if (selectedSize !== "none" && (!account || (account && selectedSize !== account.initial_balance?.toString()))) {
      setSelectedPhaseId("none");
    }
  }, [selectedSize, account]);

  const activeFirm = propFirms.find(f => f.name === formData.prop_firm);
  const activePlans = activeFirm?.plans || [];
  
  const uniquePrograms = Array.from(new Map(activePlans.map(p => [p.program_id, { id: p.program_id, name: p.program_name }])).values());
  const programPlans = activePlans.filter(p => p.program_id === selectedProgramId);
  const uniqueSizes = Array.from(new Set(programPlans.map(p => p.account_size))).sort((a,b)=>a-b);
  const sizePlans = programPlans.filter(p => p.account_size.toString() === selectedSize);
  const uniquePhases = Array.from(new Map(sizePlans.map(p => [p.phase_id, { id: p.phase_id, name: p.phase_name }])).values());
  const selectedPlanObj = sizePlans.find(p => p.phase_id === selectedPhaseId);

  if (!isOpen || !account) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.label.trim()) {
      toast.error("Account name is required");
      return;
    }

    setLoading(true);
    try {
      const accRef = doc(db, "accounts", account.id!);
      
      const newInitialBalance = Math.max(0, Number(formData.initial_balance) || 0);
      let updateData: Partial<AccountDoc> = {
        label: formData.label.trim(),
        account_type: formData.account_type,
        market_type: formData.market_type,
        currency: formData.currency,
        initial_balance: newInitialBalance,
      };

      // Recompute current_balance & current_equity from starting balance + existing trades P&L
      if (newInitialBalance !== Number(account.initial_balance || 0)) {
        const isDom = formData.market_type === "DOMESTIC" || formData.currency === "INR";
        const tSnap = await getDocs(
          query(collection(db, "trades"), where("account_id", "==", account.id))
        );
        let netPnl = 0;
        tSnap.docs.forEach((d) => {
          const t = d.data() as any;
          netPnl += isDom
            ? (t.net_pnl ?? t.profit_loss ?? 0)
            : ((t.profit_loss || 0) - (t.commission || 0));
        });
        updateData.current_balance = newInitialBalance + netPnl;
        updateData.current_equity = newInitialBalance + netPnl;
      }

      if (formData.prop_firm && selectedPlanObj) {
        const plan = selectedPlanObj;
        
        if (activeFirm && plan) {
          updateData.prop_firm = activeFirm.name;
          updateData.prop_plan_name = plan.program_name || plan.name;
          updateData.prop_plan_phase = plan.phase_name || undefined;
          updateData.rule_version_id = plan.rule_version_id;
          updateData.drawdown_type = plan.drawdown_type;
          updateData.daily_drawdown_type = plan.daily_drawdown_type;
          updateData.daily_loss_limit_pct = plan.daily_loss_limit_pct;
          updateData.max_drawdown_pct = plan.max_drawdown_pct;
        }
      } else if (!formData.prop_firm) {
        updateData.prop_firm = "";
        updateData.prop_plan_name = "";
        updateData.prop_plan_phase = "";
        updateData.rule_version_id = "";
        updateData.drawdown_type = "";
        updateData.daily_drawdown_type = "";
        updateData.daily_loss_limit_pct = 5;
        updateData.max_drawdown_pct = 10;
      }

      const cleanUpdateData = Object.fromEntries(
        Object.entries(updateData).filter(([_, v]) => v !== undefined)
      );

      await updateDoc(accRef, cleanUpdateData);
      
      toast.success("Account updated successfully");
      onUpdated();
      onClose();
    } catch (e: any) {
      toast.error(e.message || "Failed to update account");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
      <div className="bg-surface border border-default w-full max-w-md rounded-2xl overflow-hidden animate-in fade-in zoom-in duration-200 relative shadow-xl">
        <div className="flex justify-between items-center p-5 border-b border-subtle bg-elevated/50">
          <h3 className="text-lg font-bold text-primary flex items-center gap-2 tracking-tight">
            <i className="las la-pen text-xl text-blue-600 dark:text-blue-400"></i> Edit Account
          </h3>
          <button type="button" onClick={onClose} className="text-secondary hover:text-primary transition-colors bg-elevated hover:bg-base border border-subtle w-8 h-8 rounded-full flex items-center justify-center cursor-pointer">
            <i className="las la-times text-base"></i>
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
                Account Name
              </label>
              <input 
                required type="text"
                value={formData.label} onChange={e => setFormData({...formData, label: e.target.value})}
                className="w-full bg-base border border-default rounded-xl px-4 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
                Starting Balance ({formData.currency === "INR" ? "₹" : "$"})
              </label>
              <input 
                type="number"
                step="any"
                min="0"
                placeholder="e.g. 10000"
                value={formData.initial_balance}
                onChange={e => setFormData({...formData, initial_balance: e.target.value})}
                className="w-full bg-base border border-default rounded-xl px-4 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-mono font-semibold"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
                Account Type
              </label>
              <select 
                value={formData.account_type} 
                onChange={e => setFormData({...formData, account_type: e.target.value})}
                className="w-full bg-base border border-default rounded-xl px-3 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
              >
                <option value="Real">Real</option>
                {formData.market_type === "GLOBAL" && <option value="Funded">Funded</option>}
                <option value="Demo">Demo</option>
              </select>
            </div>
            
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
                Market Type
              </label>
              <select 
                value={formData.market_type} 
                onChange={e => setFormData({...formData, market_type: e.target.value as "GLOBAL" | "DOMESTIC"})}
                className="w-full bg-base border border-default rounded-xl px-3 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
              >
                <option value="GLOBAL">Global</option>
                <option value="DOMESTIC">Domestic</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
                Currency
              </label>
              <select 
                value={formData.currency} 
                onChange={e => setFormData({...formData, currency: e.target.value as "USD" | "INR"})}
                className="w-full bg-base border border-default rounded-xl px-3 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold"
              >
                <option value="USD">USD ($)</option>
                <option value="INR">INR (₹)</option>
              </select>
            </div>
          </div>

          {formData.market_type === "GLOBAL" && (
          <div className="space-y-2">
            <label className="block text-[11px] font-semibold text-secondary uppercase tracking-wider pl-0.5">
              Prop Firm Tracker
            </label>
            <select 
              value={formData.prop_firm} 
              onChange={e => setFormData({...formData, prop_firm: e.target.value})}
              className="w-full bg-base border border-default rounded-xl px-4 py-2.5 text-sm text-primary outline-none focus:border-blue-500 transition-colors font-semibold mb-3"
            >
              <option value="">None (Standard Account)</option>
              {propFirms.map((firm: PropFirmDoc) => (
                <option key={firm.id} value={firm.name}>{firm.name}</option>
              ))}
            </select>
            
            {formData.prop_firm && (
              <div className="mt-3">
                <select
                  value={selectedProgramId}
                  onChange={e => setSelectedProgramId(e.target.value)}
                  className="w-full bg-elevated border border-default rounded-xl px-4 py-3 text-primary outline-none focus:border-blue-500 focus:bg-surface transition-all font-semibold appearance-none"
                >
                  <option value="none">Select a Program...</option>
                  {uniquePrograms.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </div>
            )}
            
            {selectedProgramId !== "none" && (
              <div className="mt-3">
                <select
                  value={selectedSize}
                  onChange={e => setSelectedSize(e.target.value)}
                  className="w-full bg-elevated border border-default rounded-xl px-4 py-3 text-primary outline-none focus:border-blue-500 focus:bg-surface transition-all font-semibold appearance-none"
                >
                  <option value="none">Select Account Size...</option>
                  {uniqueSizes.map(s => (
                    <option key={s} value={s.toString()}>${s.toLocaleString()}</option>
                  ))}
                </select>
              </div>
            )}

            {selectedSize !== "none" && uniquePhases.length > 0 && (
              <div className="mt-3">
                <select
                  value={selectedPhaseId}
                  onChange={e => setSelectedPhaseId(e.target.value)}
                  className="w-full bg-elevated border border-default rounded-xl px-4 py-3 text-primary outline-none focus:border-blue-500 focus:bg-surface transition-all font-semibold appearance-none"
                >
                  <option value="none">Select Phase (if applicable)...</option>
                  {uniquePhases.map(p => (
                    <option key={p.id} value={p.id || "funded"}>{p.name || "Evaluation"}</option>
                  ))}
                </select>
              </div>
            )}
            
            {selectedPhaseId !== "none" && selectedPlanObj && (() => {
              const firm = activeFirm;
              const plan = selectedPlanObj;
              if (!firm || !plan) return null;

              // Filter rules
              const applicableRules = (firm.rules || []).filter(rule => {
                if ((!rule.applicable_program_ids || rule.applicable_program_ids.length === 0) &&
                    (!rule.applicable_plan_ids || rule.applicable_plan_ids.length === 0) &&
                    (!rule.applicable_phase_ids || rule.applicable_phase_ids.length === 0)) {
                  return true;
                }
                
                let matchesProgram = true;
                let matchesPhase = true;
                let matchesPlan = true;

                if (rule.applicable_program_ids && rule.applicable_program_ids.length > 0) {
                  matchesProgram = rule.applicable_program_ids.includes(selectedProgramId);
                }
                if (rule.applicable_phase_ids && rule.applicable_phase_ids.length > 0) {
                  matchesPhase = rule.applicable_phase_ids.includes(selectedPhaseId);
                }
                if (rule.applicable_plan_ids && rule.applicable_plan_ids.length > 0) {
                  matchesPlan = rule.applicable_plan_ids.includes(plan.id);
                }
                return matchesProgram && matchesPhase && matchesPlan;
              });

              return (
                <div className="mt-4 border-t border-subtle pt-4">
                  <h4 className="text-xs font-bold text-muted uppercase tracking-wider mb-3 flex items-center gap-2">
                    <i className="las la-list-alt text-blue-600 dark:text-blue-400"></i>
                    Account Rules Summary
                  </h4>
                  <div className="bg-base rounded-xl border border-default p-4 space-y-3">
                    <div className="flex justify-between items-center pb-2 border-b border-subtle">
                      <span className="text-sm text-muted font-medium">Prop Firm</span>
                      <span className="text-sm font-bold text-primary flex items-center gap-1">
                        {firm.name} {firm.is_popular && <i className="las la-star text-yellow-500 text-xs"></i>}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pb-2 border-b border-subtle">
                      <span className="text-sm text-muted font-medium">Account Size</span>
                      <span className="text-sm font-bold text-primary">${plan.account_size.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between items-center pb-2 border-b border-subtle">
                      <span className="text-sm text-muted font-medium">Daily Drawdown</span>
                      <span className="text-sm font-bold text-rose-500">{plan.daily_loss_limit_pct}% <span className="text-[10px] text-secondary font-normal">({plan.daily_drawdown_type || 'Balance'})</span></span>
                    </div>
                    <div className="flex justify-between items-center pb-2 border-b border-subtle">
                      <span className="text-sm text-muted font-medium">Maximum Drawdown</span>
                      <span className="text-sm font-bold text-rose-500">{plan.max_drawdown_pct}% <span className="text-[10px] text-secondary font-normal">({plan.drawdown_type || 'Static'})</span></span>
                    </div>
                    <div className="flex justify-between items-center pb-2 border-b border-subtle">
                      <span className="text-sm text-muted font-medium">Phase / Type</span>
                      <span className="text-sm font-bold text-blue-600 dark:text-blue-400">{plan.program_name || plan.name} {plan.phase_name ? `- ${plan.phase_name}` : ''}</span>
                    </div>
                    {plan.rule_version_id && (
                      <div className="flex justify-between items-center">
                        <span className="text-sm text-muted font-medium">Rule Version</span>
                        <span className="text-[10px] font-bold text-secondary bg-elevated px-2 py-0.5 rounded-md tracking-wider">{plan.rule_version_id}</span>
                      </div>
                    )}
                  </div>
                  
                  {applicableRules.length > 0 && (
                    <div className="mt-3 bg-blue-500/10 border border-blue-500/20 rounded-xl p-3 flex gap-3 items-start">
                      <i className="las la-info-circle text-blue-600 dark:text-blue-400 text-lg mt-0.5"></i>
                      <p className="text-xs text-primary leading-relaxed">
                        This firm has <b>{applicableRules.length} specific rules</b> attached to this phase. They will be actively tracked in your journal dashboard.
                      </p>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
          )}

          <div className="pt-2 flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 px-4 py-2.5 rounded-xl border border-default bg-elevated hover:bg-base text-primary font-semibold transition-colors cursor-pointer">
              Cancel
            </button>
            <button type="submit" disabled={loading} className={`flex-1 px-4 py-2.5 rounded-xl font-semibold flex items-center justify-center gap-2 cursor-pointer ${loading ? 'opacity-70 cursor-not-allowed ' + theme.buttonPrimary : theme.buttonPrimary}`}>
              {loading ? <i className="las la-spinner la-spin text-xl"></i> : <i className="las la-save text-xl"></i>}
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
