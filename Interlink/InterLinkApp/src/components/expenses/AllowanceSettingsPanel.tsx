import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  Modal,
  ScrollView,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Platform,
  KeyboardAvoidingView,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Shield,
  Tags,
  GitBranch,
  Coins,
  Plus,
  X,
  ArrowRight,
  CheckSquare,
  Square,
} from 'lucide-react-native';
import {
  getExpenseMetadata,
  getExpenseSettingsBundle,
  updateGeneralExpenseSettings,
  saveExpenseCategory,
  deleteExpenseCategory,
  saveAllowancePolicy,
  deleteAllowancePolicy,
  saveApprovalRule,
  deleteApprovalRule,
  saveFxRate,
  deleteFxRate,
  ExpenseMetadata,
  ExpenseSettingsBundle,
} from '../../api/expenseApi';
import { OptionSelectField, SelectOptionItem } from './ExpenseUiShared';

type SettingsSubTab = 'policies' | 'categories' | 'rules' | 'general';

export const AllowanceSettingsPanel: React.FC<{ onChanged?: () => void }> = ({
  onChanged,
}) => {
  const insets = useSafeAreaInsets();
  const [activeTab, setActiveTab] = useState<SettingsSubTab>('policies');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [meta, setMeta] = useState<ExpenseMetadata>({
    categories: [],
    projects: [],
    tasks: [],
    departments: [],
    userTypes: [],
    users: [],
    currencies: ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD'],
    baseCurrency: 'INR',
  });

  const [bundle, setBundle] = useState<ExpenseSettingsBundle>({
    settings: {},
    categories: [],
    policies: [],
    approvalRules: [],
    fxRates: [],
  });

  const [generalForm, setGeneralForm] = useState({
    block_duplicate_receipts: false,
    require_finance_review: true,
    sync_project_actual_cost: true,
    mileage_unit: 'KM',
    default_mileage_rate: '12.0000',
    default_per_diem_rate: '1500.00',
  });

  const [catForm, setCatForm] = useState<any>(null);
  const [polForm, setPolForm] = useState<any>(null);
  const [ruleForm, setRuleForm] = useState<any>(null);
  const [fxForm, setFxForm] = useState({
    from_currency: 'USD',
    to_currency: 'INR',
    rate: '84.00',
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, bRes] = await Promise.all([
        getExpenseMetadata(),
        getExpenseSettingsBundle(),
      ]);
      if (mRes?.data) setMeta(mRes.data);
      const bData = (bRes?.data || bRes) as ExpenseSettingsBundle;
      if (bData) {
        setBundle({
          settings: bData.settings || {},
          categories: bData.categories || [],
          policies: bData.policies || [],
          approvalRules: bData.approvalRules || [],
          fxRates: bData.fxRates || [],
        });
        if (bData.settings) {
          setGeneralForm({
            block_duplicate_receipts: Boolean(bData.settings.block_duplicate_receipts),
            require_finance_review: Boolean(bData.settings.require_finance_review),
            sync_project_actual_cost: Boolean(bData.settings.sync_project_actual_cost),
            mileage_unit: bData.settings.mileage_unit || 'KM',
            default_mileage_rate: String(bData.settings.default_mileage_rate ?? '12.0000'),
            default_per_diem_rate: String(bData.settings.default_per_diem_rate ?? '1500.00'),
          });
        }
      }
    } catch {
      Alert.alert('Error', 'Failed to load allowance settings');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSaveGeneral = async () => {
    setSaving(true);
    try {
      const res = await updateGeneralExpenseSettings(generalForm);
      if (res.success) {
        Alert.alert('Saved', 'General expense settings saved');
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save settings');
      }
    } catch {
      Alert.alert('Error', 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveCategory = async () => {
    if (!catForm?.name?.trim() || !catForm?.code?.trim()) {
      Alert.alert('Required', 'Category Name and Code are required.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveExpenseCategory(catForm);
      if (res.success) {
        Alert.alert('Saved', 'Category saved');
        setCatForm(null);
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save category');
      }
    } catch {
      Alert.alert('Error', 'Failed to save category');
    } finally {
      setSaving(false);
    }
  };

  const handleSavePolicy = async () => {
    if (!polForm?.name?.trim() || !polForm?.limit_amount) {
      Alert.alert('Required', 'Policy Name and Allowance Limit Amount are required.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveAllowancePolicy(polForm);
      if (res.success) {
        Alert.alert('Saved', 'Allowance policy saved');
        setPolForm(null);
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save policy');
      }
    } catch {
      Alert.alert('Error', 'Failed to save policy');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRule = async () => {
    if (!ruleForm?.name?.trim()) {
      Alert.alert('Required', 'Rule Name is required.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveApprovalRule(ruleForm);
      if (res.success) {
        Alert.alert('Saved', 'Approval chain rule saved');
        setRuleForm(null);
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save approval rule');
      }
    } catch {
      Alert.alert('Error', 'Failed to save approval rule');
    } finally {
      setSaving(false);
    }
  };

  const handleAddFx = async () => {
    if (!fxForm.rate || Number(fxForm.rate) <= 0) {
      Alert.alert('Required', 'Enter a valid FX rate.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveFxRate(fxForm);
      if (res.success) {
        Alert.alert('Saved', 'FX rate saved');
        loadAll();
        onChanged?.();
      } else {
        Alert.alert('Notice', res.message || 'Failed to save FX rate');
      }
    } catch {
      Alert.alert('Error', 'Failed to save FX rate');
    } finally {
      setSaving(false);
    }
  };

  const currencies = meta.currencies || ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD'];
  const currencyOptions: SelectOptionItem[] = currencies.map((c) => ({ value: c, label: c }));
  const deptOptions: SelectOptionItem[] = [
    { value: '', label: 'Select Dept' },
    ...(meta.departments || []).map((d) => ({ value: String(d.id), label: d.department_name })),
  ];
  const userTypeOptions: SelectOptionItem[] = [
    { value: '', label: 'Select User Type' },
    ...(meta.userTypes || []).map((ut) => ({ value: String(ut.id), label: ut.type_name })),
  ];
  const userOptions: SelectOptionItem[] = [
    { value: '', label: 'Select Employee' },
    ...(meta.users || []).map((u) => ({ value: String(u.id), label: u.name })),
  ];

  const modalBottom = Math.max(insets.bottom, Platform.OS === 'android' ? 20 : 16);

  return (
    <View style={styles.root}>
      {/* Sub-Tabs matching AllowanceSettingsPage.jsx */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.subTabsRow}
      >
        {[
          { key: 'policies', label: 'Allowance Policies & Eligibility', Icon: Shield },
          { key: 'categories', label: 'Expense Categories & GL Codes', Icon: Tags },
          { key: 'rules', label: 'Approval Chain Rules', Icon: GitBranch },
          { key: 'general', label: 'General & FX Rates', Icon: Coins },
        ].map((t) => {
          const active = activeTab === t.key;
          const IconComp = t.Icon;
          return (
            <TouchableOpacity
              key={t.key}
              style={[styles.subTabBtn, active && styles.subTabBtnActive]}
              onPress={() => setActiveTab(t.key as SettingsSubTab)}
            >
              <IconComp size={13} color={active ? '#FFFFFF' : '#475569'} />
              <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                {t.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {loading ? (
        <View style={styles.loaderBox}>
          <ActivityIndicator size="large" color="#0056CF" />
          <Text style={styles.loaderText}>Loading settings...</Text>
        </View>
      ) : (
        <>
          {/* TAB 1: ALLOWANCE POLICIES & ELIGIBILITY */}
          {activeTab === 'policies' && (
            <View style={styles.sectionWrap}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>
                  Allowance Policies ({bundle.policies.length})
                </Text>
                <TouchableOpacity
                  style={styles.blueAddBtn}
                  onPress={() =>
                    setPolForm({
                      name: '',
                      description: '',
                      category_id: '',
                      currency: meta.baseCurrency || 'INR',
                      period_type: 'MONTHLY',
                      limit_amount: '25000',
                      per_transaction_limit: '10000',
                      allow_mileage: false,
                      mileage_rate_per_unit: generalForm.default_mileage_rate,
                      mileage_unit: generalForm.mileage_unit,
                      allow_per_diem: false,
                      per_diem_daily_rate: generalForm.default_per_diem_rate,
                      require_receipt_above: '500',
                      is_active: true,
                      eligibility: [
                        {
                          target_type: 'ALL',
                          target_id: null,
                          target_text: 'All Employees',
                          override_limit_amount: '',
                        },
                      ],
                    })
                  }
                >
                  <Plus size={13} color="#FFFFFF" />
                  <Text style={styles.blueAddBtnText}>New Allowance Policy</Text>
                </TouchableOpacity>
              </View>

              {bundle.policies.map((p) => (
                <View key={p.id} style={styles.card}>
                  <View style={styles.cardTopRow}>
                    <View style={styles.flex1}>
                      <Text style={styles.cardTitle}>{p.name}</Text>
                      <Text style={styles.cardSub}>{p.description || 'No description'}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: p.is_active ? '#ECFDF5' : '#F1F5F9' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          { color: p.is_active ? '#047857' : '#64748B' },
                        ]}
                      >
                        {p.is_active ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.policyDetailsBox}>
                    <View style={styles.detailHalf}>
                      <Text style={styles.detailMeta}>
                        Category: <Text style={styles.bold}>{p.category_name || 'All'}</Text>
                      </Text>
                    </View>
                    <View style={styles.detailHalf}>
                      <Text style={styles.detailMeta}>
                        Period Cap:{' '}
                        <Text style={styles.bold}>
                          {p.currency} {p.limit_amount} ({p.period_type})
                        </Text>
                      </Text>
                    </View>
                    <View style={styles.detailHalf}>
                      <Text style={styles.detailMeta}>
                        Mileage:{' '}
                        <Text style={styles.bold}>
                          {p.allow_mileage
                            ? `Approved (${p.mileage_rate_per_unit}/${p.mileage_unit})`
                            : 'Disabled'}
                        </Text>
                      </Text>
                    </View>
                    <View style={styles.detailHalf}>
                      <Text style={styles.detailMeta}>
                        Per-Diem:{' '}
                        <Text style={styles.bold}>
                          {p.allow_per_diem
                            ? `Approved (${p.per_diem_daily_rate}/day)`
                            : 'Disabled'}
                        </Text>
                      </Text>
                    </View>
                  </View>

                  {(p.eligibility || []).length > 0 && (
                    <View style={styles.chipsWrap}>
                      {(p.eligibility || []).map((el, i) => (
                        <View key={i} style={styles.eligBadge}>
                          <Text style={styles.eligBadgeText}>
                            {el.target_type}: {el.target_text || `#${el.target_id}`}
                            {el.override_limit_amount
                              ? ` (Override: ${el.override_limit_amount})`
                              : ''}
                          </Text>
                        </View>
                      ))}
                    </View>
                  )}

                  <View style={styles.cardFooterActions}>
                    <TouchableOpacity
                      style={styles.outlineBtn}
                      onPress={() =>
                        setPolForm({
                          ...p,
                          category_id: p.category_id ? String(p.category_id) : '',
                          limit_amount: String(p.limit_amount ?? ''),
                          per_transaction_limit: String(p.per_transaction_limit ?? ''),
                          mileage_rate_per_unit: String(p.mileage_rate_per_unit ?? ''),
                          per_diem_daily_rate: String(p.per_diem_daily_rate ?? ''),
                          eligibility: p.eligibility?.length
                            ? p.eligibility
                            : [
                                {
                                  target_type: 'ALL',
                                  target_id: null,
                                  target_text: 'All Employees',
                                  override_limit_amount: '',
                                },
                              ],
                        })
                      }
                    >
                      <Text style={styles.outlineBtnText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerTextBtn}
                      onPress={() => {
                        Alert.alert('Delete Policy', `Delete policy "${p.name}"?`, [
                          { text: 'Cancel', style: 'cancel' },
                          {
                            text: 'Delete',
                            style: 'destructive',
                            onPress: async () => {
                              if (p.id) {
                                await deleteAllowancePolicy(p.id);
                                loadAll();
                                onChanged?.();
                              }
                            },
                          },
                        ]);
                      }}
                    >
                      <Text style={styles.dangerText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* TAB 2: CATEGORIES & GL CODES */}
          {activeTab === 'categories' && (
            <View style={styles.sectionWrap}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>Expense Categories &amp; GL Accounts</Text>
                <TouchableOpacity
                  style={styles.blueAddBtn}
                  onPress={() =>
                    setCatForm({
                      name: '',
                      code: '',
                      gl_account_code: '',
                      description: '',
                      category_type: 'STANDARD',
                      requires_receipt: true,
                      receipt_threshold_amount: '0',
                      default_per_transaction_limit: '',
                      is_active: true,
                    })
                  }
                >
                  <Plus size={13} color="#FFFFFF" />
                  <Text style={styles.blueAddBtnText}>Add Category</Text>
                </TouchableOpacity>
              </View>

              {bundle.categories.map((c) => (
                <View key={c.id} style={styles.card}>
                  <View style={styles.cardTopRow}>
                    <View style={styles.flex1}>
                      <Text style={styles.cardTitle}>{c.name}</Text>
                      <Text style={styles.cardSub}>
                        {c.code} / GL-{c.gl_account_code || '—'} • {c.category_type || 'STANDARD'}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: c.is_active ? '#ECFDF5' : '#F1F5F9' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          { color: c.is_active ? '#047857' : '#64748B' },
                        ]}
                      >
                        {c.is_active ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                  </View>

                  <View style={styles.catMetaRow}>
                    <Text style={styles.detailMeta}>
                      Receipt:{' '}
                      <Text style={styles.bold}>
                        {c.requires_receipt
                          ? `Required (>= ${c.receipt_threshold_amount ?? 0})`
                          : 'Optional'}
                      </Text>
                    </Text>
                    <Text style={styles.detailMeta}>
                      Txn Limit:{' '}
                      <Text style={styles.bold}>
                        {c.default_per_transaction_limit || 'Unlimited'}
                      </Text>
                    </Text>
                  </View>

                  <View style={styles.cardFooterActions}>
                    <TouchableOpacity
                      style={styles.outlineBtn}
                      onPress={() =>
                        setCatForm({
                          ...c,
                          receipt_threshold_amount: String(c.receipt_threshold_amount ?? '0'),
                          default_per_transaction_limit: String(
                            c.default_per_transaction_limit ?? ''
                          ),
                          requires_receipt: Boolean(c.requires_receipt),
                          is_active: Boolean(c.is_active),
                        })
                      }
                    >
                      <Text style={styles.outlineBtnText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerTextBtn}
                      onPress={async () => {
                        await deleteExpenseCategory(c.id);
                        Alert.alert('Updated', 'Category deactivated');
                        loadAll();
                        onChanged?.();
                      }}
                    >
                      <Text style={styles.dangerText}>Deactivate</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* TAB 3: APPROVAL CHAIN RULES */}
          {activeTab === 'rules' && (
            <View style={styles.sectionWrap}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.sectionTitle}>
                  Approval Chain Rules ({bundle.approvalRules.length})
                </Text>
                <TouchableOpacity
                  style={styles.blueAddBtn}
                  onPress={() =>
                    setRuleForm({
                      name: '',
                      description: '',
                      priority_order: 50,
                      is_active: true,
                      conditions_json: {
                        min_amount: 0,
                        max_amount: '',
                        department_ids: [],
                        project_linked: false,
                        out_of_policy_only: false,
                      },
                      steps_json: [
                        {
                          step_order: 1,
                          approver_type: 'REPORTING_MANAGER',
                          label: 'Reporting Manager',
                          fallback_to_dept_head: true,
                        },
                        {
                          step_order: 2,
                          approver_type: 'FINANCE_REVIEWER',
                          label: 'Finance Review',
                        },
                      ],
                    })
                  }
                >
                  <Plus size={13} color="#FFFFFF" />
                  <Text style={styles.blueAddBtnText}>New Approval Rule</Text>
                </TouchableOpacity>
              </View>

              {bundle.approvalRules.map((r) => (
                <View key={r.id} style={styles.card}>
                  <View style={styles.cardTopRow}>
                    <View style={styles.ruleTitleRow}>
                      <View style={styles.prioBadge}>
                        <Text style={styles.prioBadgeText}>P{r.priority_order}</Text>
                      </View>
                      <Text style={styles.cardTitle}>{r.name}</Text>
                    </View>
                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: r.is_active ? '#ECFDF5' : '#F1F5F9' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusPillText,
                          { color: r.is_active ? '#047857' : '#64748B' },
                        ]}
                      >
                        {r.is_active ? 'Active' : 'Inactive'}
                      </Text>
                    </View>
                  </View>

                  {r.description ? <Text style={styles.cardSub}>{r.description}</Text> : null}

                  <View style={styles.chainFlowWrap}>
                    {(r.steps_json || []).map((st, idx) => (
                      <React.Fragment key={idx}>
                        <View style={styles.chainStepPill}>
                          <Text style={styles.chainStepText}>
                            {idx + 1}. {st.label || st.approver_type}
                          </Text>
                        </View>
                        {idx < (r.steps_json || []).length - 1 && (
                          <ArrowRight size={12} color="#94A3B8" />
                        )}
                      </React.Fragment>
                    ))}
                  </View>

                  <View style={styles.cardFooterActions}>
                    <TouchableOpacity
                      style={styles.outlineBtn}
                      onPress={() => setRuleForm({ ...r })}
                    >
                      <Text style={styles.outlineBtnText}>Edit</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.dangerTextBtn}
                      onPress={async () => {
                        if (r.id) {
                          await deleteApprovalRule(r.id);
                          Alert.alert('Deleted', 'Rule deleted');
                          loadAll();
                          onChanged?.();
                        }
                      }}
                    >
                      <Text style={styles.dangerText}>Delete</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </View>
          )}

          {/* TAB 4: GENERAL & FX RATES */}
          {activeTab === 'general' && (
            <View style={styles.sectionWrap}>
              <View style={styles.card}>
                <Text style={styles.cardHeading}>Company Expense Controls</Text>

                {[
                  {
                    key: 'block_duplicate_receipts',
                    label:
                      'Block submission when duplicate receipt hash is detected (otherwise warn & allow Finance override)',
                  },
                  {
                    key: 'require_finance_review',
                    label: 'Always include Finance Review stage before final payout approval',
                  },
                  {
                    key: 'sync_project_actual_cost',
                    label: 'Automatically roll up approved project expenses into Project Actual Cost',
                  },
                ].map((opt) => {
                  const checked = Boolean((generalForm as any)[opt.key]);
                  return (
                    <TouchableOpacity
                      key={opt.key}
                      style={styles.checkRow}
                      onPress={() =>
                        setGeneralForm((prev) => ({ ...prev, [opt.key]: !checked }))
                      }
                    >
                      {checked ? (
                        <CheckSquare size={18} color="#0056CF" />
                      ) : (
                        <Square size={18} color="#94A3B8" />
                      )}
                      <Text style={styles.checkLabel}>{opt.label}</Text>
                    </TouchableOpacity>
                  );
                })}

                <View style={styles.threeCol}>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>MILEAGE UNIT</Text>
                    <OptionSelectField
                      value={generalForm.mileage_unit}
                      options={[
                        { value: 'KM', label: 'KM' },
                        { value: 'MILE', label: 'MILE' },
                      ]}
                      title="Mileage Unit"
                      onChange={(v) => setGeneralForm((p) => ({ ...p, mileage_unit: v }))}
                    />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>DEFAULT MILEAGE</Text>
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      value={generalForm.default_mileage_rate}
                      onChangeText={(v) =>
                        setGeneralForm((p) => ({ ...p, default_mileage_rate: v }))
                      }
                    />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>DEFAULT PER-DIEM</Text>
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      value={generalForm.default_per_diem_rate}
                      onChangeText={(v) =>
                        setGeneralForm((p) => ({ ...p, default_per_diem_rate: v }))
                      }
                    />
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.blueSaveBtn}
                  disabled={saving}
                  onPress={handleSaveGeneral}
                >
                  <Text style={styles.blueAddBtnText}>Save Controls</Text>
                </TouchableOpacity>
              </View>

              <View style={styles.card}>
                <Text style={styles.cardHeading}>Exchange Rates (FX)</Text>
                <View style={styles.fxInputRow}>
                  <View style={{ width: 88 }}>
                    <OptionSelectField
                      value={fxForm.from_currency}
                      options={currencyOptions}
                      title="From Currency"
                      onChange={(v) => setFxForm((p) => ({ ...p, from_currency: v }))}
                    />
                  </View>
                  <View style={{ width: 88 }}>
                    <OptionSelectField
                      value={fxForm.to_currency}
                      options={currencyOptions}
                      title="To Currency"
                      onChange={(v) => setFxForm((p) => ({ ...p, to_currency: v }))}
                    />
                  </View>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="decimal-pad"
                    value={fxForm.rate}
                    onChangeText={(v) => setFxForm((p) => ({ ...p, rate: v }))}
                    placeholder="Rate"
                  />
                  <TouchableOpacity style={styles.darkAddBtn} onPress={handleAddFx}>
                    <Text style={styles.blueAddBtnText}>Add</Text>
                  </TouchableOpacity>
                </View>

                {bundle.fxRates.map((fx) => (
                  <View key={fx.id} style={styles.fxListRow}>
                    <Text style={styles.fxRateText}>
                      1 {fx.from_currency} = {Number(fx.rate)} {fx.to_currency}
                    </Text>
                    <TouchableOpacity
                      onPress={async () => {
                        await deleteFxRate(fx.id);
                        loadAll();
                        onChanged?.();
                      }}
                    >
                      <Text style={styles.dangerText}>Remove</Text>
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </View>
          )}
        </>
      )}

      {/* Category Edit / Create Modal */}
      <Modal
        visible={Boolean(catForm)}
        transparent
        animationType="fade"
        onRequestClose={() => setCatForm(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCard, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {catForm?.id ? 'Edit Category' : 'New Expense Category'}
              </Text>
              <TouchableOpacity onPress={() => setCatForm(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {catForm && (
              <ScrollView contentContainerStyle={styles.modalBody}>
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    placeholder="Category Name"
                    value={catForm.name}
                    onChangeText={(v) => setCatForm({ ...catForm, name: v })}
                  />
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    placeholder="Code (e.g. TRV)"
                    value={catForm.code}
                    autoCapitalize="characters"
                    onChangeText={(v) => setCatForm({ ...catForm, code: v.toUpperCase() })}
                  />
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    placeholder="GL Account (6110)"
                    value={catForm.gl_account_code || ''}
                    onChangeText={(v) => setCatForm({ ...catForm, gl_account_code: v })}
                  />
                  <View style={styles.flex1}>
                    <OptionSelectField
                      value={catForm.category_type || 'STANDARD'}
                      options={[
                        { value: 'STANDARD', label: 'STANDARD' },
                        { value: 'MILEAGE', label: 'MILEAGE' },
                        { value: 'PER_DIEM', label: 'PER_DIEM' },
                      ]}
                      title="Category Type"
                      onChange={(v) => setCatForm({ ...catForm, category_type: v })}
                    />
                  </View>
                </View>
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="decimal-pad"
                    placeholder="Receipt Threshold"
                    value={String(catForm.receipt_threshold_amount ?? '')}
                    onChangeText={(v) => setCatForm({ ...catForm, receipt_threshold_amount: v })}
                  />
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="decimal-pad"
                    placeholder="Max Per-Txn Limit"
                    value={String(catForm.default_per_transaction_limit ?? '')}
                    onChangeText={(v) =>
                      setCatForm({ ...catForm, default_per_transaction_limit: v })
                    }
                  />
                </View>
                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() =>
                    setCatForm({ ...catForm, requires_receipt: !catForm.requires_receipt })
                  }
                >
                  {catForm.requires_receipt ? (
                    <CheckSquare size={18} color="#0056CF" />
                  ) : (
                    <Square size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkLabel}>Requires Receipt Attachment</Text>
                </TouchableOpacity>
                <View style={styles.modalFooter}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setCatForm(null)}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.blueSaveBtn}
                    disabled={saving}
                    onPress={handleSaveCategory}
                  >
                    <Text style={styles.blueAddBtnText}>Save</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Allowance Policy Edit / Create Modal */}
      <Modal
        visible={Boolean(polForm)}
        transparent
        animationType="slide"
        onRequestClose={() => setPolForm(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCardTall, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {polForm?.id ? 'Edit Allowance Policy' : 'New Allowance Policy'}
              </Text>
              <TouchableOpacity onPress={() => setPolForm(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {polForm && (
              <ScrollView contentContainerStyle={styles.modalBody}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Policy Name *"
                  value={polForm.name}
                  onChangeText={(v) => setPolForm({ ...polForm, name: v })}
                />
                <View style={styles.twoCol}>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>CATEGORY</Text>
                    <OptionSelectField
                      value={String(polForm.category_id || '')}
                      options={[
                        { value: '', label: 'All Categories (General)' },
                        ...bundle.categories.map((c) => ({ value: String(c.id), label: c.name })),
                      ]}
                      title="Category"
                      onChange={(v) => setPolForm({ ...polForm, category_id: v })}
                    />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>PERIOD TYPE</Text>
                    <OptionSelectField
                      value={polForm.period_type || 'MONTHLY'}
                      options={[
                        { value: 'PER_CLAIM', label: 'PER CLAIM' },
                        { value: 'DAILY', label: 'DAILY' },
                        { value: 'MONTHLY', label: 'MONTHLY' },
                        { value: 'QUARTERLY', label: 'QUARTERLY' },
                        { value: 'YEARLY', label: 'YEARLY' },
                      ]}
                      title="Period Type"
                      onChange={(v) => setPolForm({ ...polForm, period_type: v })}
                    />
                  </View>
                </View>

                <View style={styles.twoCol}>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>ALLOWANCE LIMIT *</Text>
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      value={String(polForm.limit_amount ?? '')}
                      onChangeText={(v) => setPolForm({ ...polForm, limit_amount: v })}
                    />
                  </View>
                  <View style={styles.flex1}>
                    <Text style={styles.subLbl}>PER-TXN LIMIT</Text>
                    <TextInput
                      style={styles.textInput}
                      keyboardType="decimal-pad"
                      value={String(polForm.per_transaction_limit ?? '')}
                      onChangeText={(v) => setPolForm({ ...polForm, per_transaction_limit: v })}
                    />
                  </View>
                </View>

                <View style={styles.rateRow}>
                  <TouchableOpacity
                    style={styles.rateCheck}
                    onPress={() =>
                      setPolForm({ ...polForm, allow_mileage: !polForm.allow_mileage })
                    }
                  >
                    {polForm.allow_mileage ? (
                      <CheckSquare size={17} color="#0056CF" />
                    ) : (
                      <Square size={17} color="#94A3B8" />
                    )}
                    <Text style={styles.bold}>Approve Mileage</Text>
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.textInput, { width: 100 }]}
                    keyboardType="decimal-pad"
                    placeholder="Rate"
                    value={String(polForm.mileage_rate_per_unit ?? '')}
                    onChangeText={(v) => setPolForm({ ...polForm, mileage_rate_per_unit: v })}
                  />
                </View>

                <View style={styles.rateRow}>
                  <TouchableOpacity
                    style={styles.rateCheck}
                    onPress={() =>
                      setPolForm({ ...polForm, allow_per_diem: !polForm.allow_per_diem })
                    }
                  >
                    {polForm.allow_per_diem ? (
                      <CheckSquare size={17} color="#0056CF" />
                    ) : (
                      <Square size={17} color="#94A3B8" />
                    )}
                    <Text style={styles.bold}>Approve Per-Diem</Text>
                  </TouchableOpacity>
                  <TextInput
                    style={[styles.textInput, { width: 100 }]}
                    keyboardType="decimal-pad"
                    placeholder="Daily Rate"
                    value={String(polForm.per_diem_daily_rate ?? '')}
                    onChangeText={(v) => setPolForm({ ...polForm, per_diem_daily_rate: v })}
                  />
                </View>

                {/* Eligibility Targets */}
                <View style={styles.subSectionDivider}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.subLbl}>ELIGIBILITY TARGETS</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setPolForm({
                          ...polForm,
                          eligibility: [
                            ...(polForm.eligibility || []),
                            {
                              target_type: 'DEPARTMENT',
                              target_id: '',
                              target_text: '',
                              override_limit_amount: '',
                            },
                          ],
                        })
                      }
                    >
                      <Text style={styles.blueLinkText}>+ Add Target</Text>
                    </TouchableOpacity>
                  </View>

                  {(polForm.eligibility || []).map((el: any, idx: number) => (
                    <View key={idx} style={styles.eligRowCard}>
                      <View style={styles.twoCol}>
                        <View style={styles.flex1}>
                          <OptionSelectField
                            value={el.target_type}
                            options={[
                              { value: 'ALL', label: 'All Employees' },
                              { value: 'DEPARTMENT', label: 'Department' },
                              { value: 'USER_TYPE', label: 'User Type' },
                              { value: 'DESIGNATION', label: 'Designation' },
                              { value: 'USER', label: 'Specific Employee' },
                            ]}
                            title="Target Type"
                            onChange={(v) => {
                              const copy = [...polForm.eligibility];
                              copy[idx] = {
                                ...copy[idx],
                                target_type: v,
                                target_id: '',
                                target_text: v === 'ALL' ? 'All Employees' : '',
                              };
                              setPolForm({ ...polForm, eligibility: copy });
                            }}
                          />
                        </View>
                        <TextInput
                          style={[styles.textInput, { width: 100 }]}
                          keyboardType="decimal-pad"
                          placeholder="Override"
                          value={String(el.override_limit_amount ?? '')}
                          onChangeText={(v) => {
                            const copy = [...polForm.eligibility];
                            copy[idx] = { ...copy[idx], override_limit_amount: v };
                            setPolForm({ ...polForm, eligibility: copy });
                          }}
                        />
                        <TouchableOpacity
                          style={styles.removeRowX}
                          onPress={() =>
                            setPolForm({
                              ...polForm,
                              eligibility: polForm.eligibility.filter(
                                (_: any, i: number) => i !== idx
                              ),
                            })
                          }
                        >
                          <X size={16} color="#E11D48" />
                        </TouchableOpacity>
                      </View>

                      {el.target_type === 'DEPARTMENT' && (
                        <OptionSelectField
                          value={String(el.target_id || '')}
                          options={deptOptions}
                          title="Department"
                          searchable
                          onChange={(v) => {
                            const d = meta.departments.find((x) => String(x.id) === v);
                            const copy = [...polForm.eligibility];
                            copy[idx] = {
                              ...copy[idx],
                              target_id: v,
                              target_text: d?.department_name || '',
                            };
                            setPolForm({ ...polForm, eligibility: copy });
                          }}
                        />
                      )}
                      {el.target_type === 'USER_TYPE' && (
                        <OptionSelectField
                          value={String(el.target_id || '')}
                          options={userTypeOptions}
                          title="User Type"
                          onChange={(v) => {
                            const ut = (meta.userTypes || []).find((x) => String(x.id) === v);
                            const copy = [...polForm.eligibility];
                            copy[idx] = {
                              ...copy[idx],
                              target_id: v,
                              target_text: ut?.type_name || '',
                            };
                            setPolForm({ ...polForm, eligibility: copy });
                          }}
                        />
                      )}
                      {el.target_type === 'USER' && (
                        <OptionSelectField
                          value={String(el.target_id || '')}
                          options={userOptions}
                          title="Employee"
                          searchable
                          onChange={(v) => {
                            const u = (meta.users || []).find((x) => String(x.id) === v);
                            const copy = [...polForm.eligibility];
                            copy[idx] = {
                              ...copy[idx],
                              target_id: v,
                              target_text: u?.name || '',
                            };
                            setPolForm({ ...polForm, eligibility: copy });
                          }}
                        />
                      )}
                      {el.target_type === 'DESIGNATION' && (
                        <TextInput
                          style={styles.textInput}
                          placeholder="Exact Designation"
                          value={el.target_text || ''}
                          onChangeText={(v) => {
                            const copy = [...polForm.eligibility];
                            copy[idx] = { ...copy[idx], target_text: v };
                            setPolForm({ ...polForm, eligibility: copy });
                          }}
                        />
                      )}
                    </View>
                  ))}
                </View>

                <View style={styles.modalFooter}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setPolForm(null)}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.blueSaveBtn}
                    disabled={saving}
                    onPress={handleSavePolicy}
                  >
                    <Text style={styles.blueAddBtnText}>Save Policy</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Approval Rule Modal */}
      <Modal
        visible={Boolean(ruleForm)}
        transparent
        animationType="slide"
        onRequestClose={() => setRuleForm(null)}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalCardTall, { paddingBottom: modalBottom }]}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                {ruleForm?.id ? 'Edit Approval Rule' : 'New Approval Chain Rule'}
              </Text>
              <TouchableOpacity onPress={() => setRuleForm(null)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            {ruleForm && (
              <ScrollView contentContainerStyle={styles.modalBody}>
                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.textInput, { flex: 2 }]}
                    placeholder="Rule Name *"
                    value={ruleForm.name}
                    onChangeText={(v) => setRuleForm({ ...ruleForm, name: v })}
                  />
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="numeric"
                    placeholder="Priority"
                    value={String(ruleForm.priority_order ?? 50)}
                    onChangeText={(v) => setRuleForm({ ...ruleForm, priority_order: v })}
                  />
                </View>

                <View style={styles.twoCol}>
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="decimal-pad"
                    placeholder="Min Amount"
                    value={String(ruleForm.conditions_json?.min_amount ?? '')}
                    onChangeText={(v) =>
                      setRuleForm({
                        ...ruleForm,
                        conditions_json: {
                          ...ruleForm.conditions_json,
                          min_amount: v === '' ? null : Number(v),
                        },
                      })
                    }
                  />
                  <TextInput
                    style={[styles.textInput, styles.flex1]}
                    keyboardType="decimal-pad"
                    placeholder="Max Amount"
                    value={String(ruleForm.conditions_json?.max_amount ?? '')}
                    onChangeText={(v) =>
                      setRuleForm({
                        ...ruleForm,
                        conditions_json: {
                          ...ruleForm.conditions_json,
                          max_amount: v === '' ? null : Number(v),
                        },
                      })
                    }
                  />
                </View>

                <TouchableOpacity
                  style={styles.checkRow}
                  onPress={() =>
                    setRuleForm({
                      ...ruleForm,
                      conditions_json: {
                        ...ruleForm.conditions_json,
                        out_of_policy_only: !ruleForm.conditions_json?.out_of_policy_only,
                      },
                    })
                  }
                >
                  {ruleForm.conditions_json?.out_of_policy_only ? (
                    <CheckSquare size={18} color="#0056CF" />
                  ) : (
                    <Square size={18} color="#94A3B8" />
                  )}
                  <Text style={styles.checkLabel}>Out-of-Policy Only</Text>
                </TouchableOpacity>

                <View style={styles.subSectionDivider}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.subLbl}>APPROVAL CHAIN STEPS</Text>
                    <TouchableOpacity
                      onPress={() =>
                        setRuleForm({
                          ...ruleForm,
                          steps_json: [
                            ...(ruleForm.steps_json || []),
                            {
                              step_order: (ruleForm.steps_json || []).length + 1,
                              approver_type: 'DEPARTMENT_HEAD',
                              label: 'Department Head',
                            },
                          ],
                        })
                      }
                    >
                      <Text style={styles.blueLinkText}>+ Add Step</Text>
                    </TouchableOpacity>
                  </View>

                  {(ruleForm.steps_json || []).map((st: any, idx: number) => (
                    <View key={idx} style={styles.eligRowCard}>
                      <View style={styles.twoCol}>
                        <Text style={styles.stepNumTag}>#{idx + 1}</Text>
                        <View style={styles.flex1}>
                          <OptionSelectField
                            value={st.approver_type}
                            options={[
                              { value: 'REPORTING_MANAGER', label: 'Reporting Manager' },
                              { value: 'DEPARTMENT_HEAD', label: 'Department Head' },
                              { value: 'PROJECT_MANAGER', label: 'Project Manager' },
                              { value: 'FINANCE_REVIEWER', label: 'Finance Reviewer' },
                              { value: 'USER_TYPE', label: 'Specific User Type' },
                              { value: 'SPECIFIC_USER', label: 'Specific User' },
                            ]}
                            title={`Step #${idx + 1} Approver`}
                            onChange={(v) => {
                              const copy = [...ruleForm.steps_json];
                              copy[idx] = {
                                ...copy[idx],
                                approver_type: v,
                                label: v.replace(/_/g, ' '),
                              };
                              setRuleForm({ ...ruleForm, steps_json: copy });
                            }}
                          />
                        </View>
                        <TouchableOpacity
                          style={styles.removeRowX}
                          onPress={() =>
                            setRuleForm({
                              ...ruleForm,
                              steps_json: ruleForm.steps_json.filter(
                                (_: any, i: number) => i !== idx
                              ),
                            })
                          }
                        >
                          <X size={16} color="#E11D48" />
                        </TouchableOpacity>
                      </View>

                      {st.approver_type === 'SPECIFIC_USER' ? (
                        <OptionSelectField
                          value={String(st.user_id || '')}
                          options={userOptions}
                          title="Select Approver"
                          searchable
                          onChange={(v) => {
                            const copy = [...ruleForm.steps_json];
                            copy[idx] = { ...copy[idx], user_id: v ? Number(v) : null };
                            setRuleForm({ ...ruleForm, steps_json: copy });
                          }}
                        />
                      ) : st.approver_type === 'USER_TYPE' ? (
                        <OptionSelectField
                          value={String(st.user_type_id || '')}
                          options={userTypeOptions}
                          title="Select User Type"
                          onChange={(v) => {
                            const copy = [...ruleForm.steps_json];
                            copy[idx] = { ...copy[idx], user_type_id: v ? Number(v) : null };
                            setRuleForm({ ...ruleForm, steps_json: copy });
                          }}
                        />
                      ) : (
                        <TextInput
                          style={styles.textInput}
                          placeholder="Step Label"
                          value={st.label || ''}
                          onChangeText={(v) => {
                            const copy = [...ruleForm.steps_json];
                            copy[idx] = { ...copy[idx], label: v };
                            setRuleForm({ ...ruleForm, steps_json: copy });
                          }}
                        />
                      )}
                    </View>
                  ))}
                </View>

                <View style={styles.modalFooter}>
                  <TouchableOpacity style={styles.cancelBtn} onPress={() => setRuleForm(null)}>
                    <Text style={styles.cancelBtnText}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.blueSaveBtn}
                    disabled={saving}
                    onPress={handleSaveRule}
                  >
                    <Text style={styles.blueAddBtnText}>Save Rule</Text>
                  </TouchableOpacity>
                </View>
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  bold: { fontWeight: '700', color: '#0F172A' },
  root: { gap: 12 },
  subTabsRow: { gap: 8, paddingVertical: 2 },
  subTabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subTabBtnActive: { backgroundColor: '#0F172A', borderColor: '#0F172A' },
  subTabText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  subTabTextActive: { color: '#FFFFFF' },
  loaderBox: { padding: 36, alignItems: 'center', gap: 8 },
  loaderText: { fontSize: 13, color: '#64748B' },
  sectionWrap: { gap: 12 },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  sectionTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A', flex: 1 },
  blueAddBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#0056CF',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
  },
  blueAddBtnText: { fontSize: 12, fontWeight: '700', color: '#FFFFFF' },
  blueSaveBtn: {
    backgroundColor: '#0056CF',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 11,
    alignItems: 'center',
    alignSelf: 'flex-start',
  },
  darkAddBtn: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  cardTitle: { fontSize: 14, fontWeight: '800', color: '#0F172A' },
  cardHeading: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  cardSub: { fontSize: 12, color: '#64748B', marginTop: 2 },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  statusPillText: { fontSize: 10.5, fontWeight: '700' },
  policyDetailsBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#F1F5F9',
    padding: 10,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  detailHalf: { width: '48%' },
  detailMeta: { fontSize: 11.5, color: '#64748B' },
  catMetaRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  eligBadge: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  eligBadgeText: { fontSize: 10.5, fontWeight: '700', color: '#1D4ED8' },
  cardFooterActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  outlineBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  outlineBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  dangerTextBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 9,
  },
  dangerText: { fontSize: 12, fontWeight: '700', color: '#E11D48' },
  ruleTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  prioBadge: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  prioBadgeText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  chainFlowWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  chainStepPill: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  chainStepText: { fontSize: 11, fontWeight: '700', color: '#1E40AF' },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  checkLabel: { fontSize: 12.5, fontWeight: '600', color: '#334155', flex: 1, lineHeight: 18 },
  subLbl: {
    fontSize: 10,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.4,
    marginBottom: 4,
  },
  threeCol: { flexDirection: 'row', gap: 8 },
  twoCol: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  textInput: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 11,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 12.5,
    color: '#0F172A',
  },
  fxInputRow: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  fxListRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 9,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  fxRateText: { fontSize: 12.5, fontWeight: '700', color: '#1E293B' },
  modalOverlay: {
    flex: 1,
    justifyContent: 'center',
    padding: 16,
    backgroundColor: 'rgba(15, 23, 42, 0.6)',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    maxHeight: '85%',
    overflow: 'hidden',
  },
  modalCardTall: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    maxHeight: '90%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  modalTitle: { fontSize: 15, fontWeight: '800', color: '#0F172A' },
  modalBody: { padding: 16, gap: 10 },
  rateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  rateCheck: { flexDirection: 'row', alignItems: 'center', gap: 7, flex: 1 },
  subSectionDivider: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 12,
    gap: 8,
  },
  blueLinkText: { fontSize: 12, fontWeight: '700', color: '#2563EB' },
  eligRowCard: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 8,
  },
  removeRowX: { padding: 6 },
  stepNumTag: { fontSize: 12, fontWeight: '800', color: '#64748B', minWidth: 26 },
  modalFooter: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    paddingTop: 10,
  },
  cancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  cancelBtnText: { fontSize: 12.5, fontWeight: '700', color: '#334155' },
});
