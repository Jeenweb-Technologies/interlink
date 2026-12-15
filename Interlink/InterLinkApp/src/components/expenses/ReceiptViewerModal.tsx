import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  Image,
  StyleSheet,
  Linking,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Receipt,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Download,
  X,
  FileText,
  AlertTriangle,
  Copy,
} from 'lucide-react-native';
import {
  ExpenseReceipt,
  ExpenseLineItem,
  resolveExpenseReceiptUrl,
  formatExpenseMoney,
} from '../../api/expenseApi';

interface ReceiptViewerModalProps {
  visible: boolean;
  receipts: ExpenseReceipt[];
  initialIndex?: number;
  lineItem?: ExpenseLineItem | null;
  baseCurrency?: string;
  onClose: () => void;
}

export const ReceiptViewerModal: React.FC<ReceiptViewerModalProps> = ({
  visible,
  receipts = [],
  initialIndex = 0,
  lineItem = null,
  baseCurrency = 'INR',
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [activeIdx, setActiveIdx] = useState(initialIndex);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [imgLoading, setImgLoading] = useState(false);

  useEffect(() => {
    setActiveIdx(initialIndex || 0);
    setZoom(1);
    setRotation(0);
  }, [initialIndex, visible]);

  const current = receipts[activeIdx] || receipts[0] || null;

  useEffect(() => {
    let alive = true;
    const loadUrl = async () => {
      if (!current?.file_path) {
        if (alive) setResolvedUrl('');
        return;
      }
      const u = await resolveExpenseReceiptUrl(current.file_path);
      if (alive) setResolvedUrl(u);
    };
    loadUrl();
    return () => {
      alive = false;
    };
  }, [current?.file_path]);

  if (!visible || !current) return null;

  const ext = (current.file_name || '').split('.').pop()?.toLowerCase() || '';
  const isPdf = ext === 'pdf' || (current.mime_type || '').includes('pdf');
  const dupMatches = Array.isArray(lineItem?.duplicate_details_json)
    ? lineItem.duplicate_details_json
    : [];

  const handleOpenExternal = async () => {
    try {
      if (resolvedUrl) {
        await Linking.openURL(resolvedUrl);
      }
    } catch {
      Alert.alert('Error', `Cannot open "${current.file_name}"`);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.container, { paddingTop: Math.max(insets.top, 12) }]}>
          {/* Dark Header Toolbar matching web ReceiptViewerModal */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <View style={styles.headerIconBox}>
                <Receipt size={16} color="#93C5FD" />
              </View>
              <View style={styles.flex1}>
                <Text style={styles.fileTitle} numberOfLines={1}>
                  {current.file_name}
                </Text>
                <Text style={styles.fileHash} numberOfLines={1}>
                  SHA-256: {current.sha256_hash ? `${current.sha256_hash.slice(0, 16)}...` : '—'} •{' '}
                  {((current.file_size || 0) / 1024).toFixed(1)} KB
                </Text>
              </View>
            </View>

            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <X size={18} color="#CBD5E1" />
            </TouchableOpacity>
          </View>

          {/* Controls Bar */}
          <View style={styles.controlsBar}>
            {!isPdf ? (
              <View style={styles.zoomControls}>
                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                >
                  <ZoomOut size={14} color="#FFFFFF" />
                </TouchableOpacity>
                <Text style={styles.zoomPct}>{Math.round(zoom * 100)}%</Text>
                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                >
                  <ZoomIn size={14} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => setRotation((r) => (r + 90) % 360)}
                >
                  <RotateCw size={14} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.toolBtn}
                  onPress={() => {
                    setZoom(1);
                    setRotation(0);
                  }}
                >
                  <Text style={styles.toolBtnText}>Reset</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={styles.pdfHint}>PDF Document</Text>
            )}

            <TouchableOpacity style={styles.downloadBtn} onPress={handleOpenExternal}>
              <Download size={13} color="#FFFFFF" />
              <Text style={styles.downloadBtnText}>Download</Text>
            </TouchableOpacity>
          </View>

          {/* Scrollable Body: Canvas + Details Panel */}
          <ScrollView
            style={styles.flex1}
            contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 20) + 16 }}
          >
            {/* Preview Canvas */}
            <View style={styles.canvasWrap}>
              {isPdf ? (
                <View style={styles.pdfPreviewCard}>
                  <FileText size={42} color="#60A5FA" />
                  <Text style={styles.pdfCardTitle}>{current.file_name}</Text>
                  <Text style={styles.pdfCardSub}>
                    Tap Open / Download above to inspect this PDF receipt in your viewer.
                  </Text>
                  <TouchableOpacity style={styles.pdfOpenBtn} onPress={handleOpenExternal}>
                    <Download size={14} color="#FFFFFF" />
                    <Text style={styles.downloadBtnText}>Open PDF Receipt</Text>
                  </TouchableOpacity>
                </View>
              ) : resolvedUrl ? (
                <View style={styles.imageStage}>
                  {imgLoading && (
                    <ActivityIndicator size="large" color="#60A5FA" style={styles.imgLoader} />
                  )}
                  <Image
                    source={{ uri: resolvedUrl }}
                    resizeMode="contain"
                    onLoadStart={() => setImgLoading(true)}
                    onLoadEnd={() => setImgLoading(false)}
                    style={[
                      styles.previewImage,
                      {
                        transform: [{ scale: zoom }, { rotate: `${rotation}deg` }],
                      },
                    ]}
                  />
                </View>
              ) : (
                <ActivityIndicator size="large" color="#60A5FA" />
              )}
            </View>

            {/* Multi-Receipt Switcher */}
            {receipts.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.switcherStrip}
                contentContainerStyle={styles.switcherContent}
              >
                {receipts.map((rec, idx) => {
                  const active = idx === activeIdx;
                  return (
                    <TouchableOpacity
                      key={rec.id || idx}
                      style={[styles.switchPill, active && styles.switchPillActive]}
                      onPress={() => {
                        setActiveIdx(idx);
                        setZoom(1);
                        setRotation(0);
                      }}
                    >
                      <Text style={[styles.switchPillText, active && styles.switchPillTextActive]}>
                        Receipt #{idx + 1}: {rec.file_name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}

            {/* Right Context Panel on Web -> Below Canvas on Mobile */}
            <View style={styles.detailsPanel}>
              <Text style={styles.detailsHeading}>RECEIPT VERIFICATION DETAILS</Text>

              {lineItem ? (
                <View style={styles.metaCard}>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLbl}>Expense Date</Text>
                    <Text style={styles.metaVal}>
                      {String(lineItem.expense_date || '').slice(0, 10) || '—'}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLbl}>Category</Text>
                    <Text style={styles.metaVal}>{lineItem.category_name || '—'}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLbl}>Merchant</Text>
                    <Text style={styles.metaVal}>{lineItem.merchant_name || '—'}</Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLbl}>Claimed Amount</Text>
                    <Text style={[styles.metaVal, { color: '#1D4ED8', fontWeight: '800' }]}>
                      {formatExpenseMoney(lineItem.amount, lineItem.currency)}
                    </Text>
                  </View>
                  <View style={styles.metaRow}>
                    <Text style={styles.metaLbl}>Base Amount</Text>
                    <Text style={styles.metaVal}>
                      {formatExpenseMoney(lineItem.base_amount, baseCurrency)}
                    </Text>
                  </View>
                  {lineItem.project_name ? (
                    <View style={styles.metaRow}>
                      <Text style={styles.metaLbl}>Project</Text>
                      <Text style={styles.metaVal}>{lineItem.project_name}</Text>
                    </View>
                  ) : null}
                  {lineItem.description ? (
                    <View style={styles.descBox}>
                      <Text style={styles.metaLbl}>Description</Text>
                      <Text style={styles.descText}>{lineItem.description}</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.metaCard}>
                  <Text style={styles.metaVal}>
                    Uploaded by {current.uploader_name || 'Employee'}
                    {current.created_at
                      ? ` on ${new Date(current.created_at).toLocaleString()}`
                      : ''}
                  </Text>
                </View>
              )}

              {lineItem?.policy_warning ? (
                <View style={styles.warnCard}>
                  <View style={styles.warnHeader}>
                    <AlertTriangle size={14} color="#D97706" />
                    <Text style={styles.warnTitle}>Policy Limit Warning</Text>
                  </View>
                  <Text style={styles.warnText}>{lineItem.policy_warning}</Text>
                </View>
              ) : null}

              {lineItem?.duplicate_flag && lineItem.duplicate_flag !== 'NONE' ? (
                <View
                  style={[
                    styles.dupCard,
                    lineItem.duplicate_flag === 'OVERRIDDEN' && styles.dupCardOverridden,
                  ]}
                >
                  <View style={styles.warnHeader}>
                    <Copy
                      size={14}
                      color={lineItem.duplicate_flag === 'OVERRIDDEN' ? '#475569' : '#BE123C'}
                    />
                    <Text
                      style={[
                        styles.dupTitle,
                        lineItem.duplicate_flag === 'OVERRIDDEN' && { color: '#334155' },
                      ]}
                    >
                      Duplicate Flag: {lineItem.duplicate_flag.replace(/_/g, ' ')}
                    </Text>
                  </View>
                  {dupMatches.map((m, idx) => (
                    <View key={idx} style={styles.dupMatchRow}>
                      <Text style={styles.dupMatchCode}>
                        {m.claim_code || `Claim #${m.claim_id}`}
                      </Text>
                      <Text style={styles.dupMatchSub}>
                        {m.claim_title || m.file_name} ({m.claim_status})
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.85)',
  },
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
    borderWidth: 1,
    borderColor: 'rgba(96, 165, 250, 0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fileTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  fileHash: {
    fontSize: 10.5,
    color: '#94A3B8',
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#1E293B',
    alignItems: 'center',
    justifyContent: 'center',
  },
  controlsBar: {
    backgroundColor: '#1E293B',
    paddingHorizontal: 14,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#334155',
  },
  zoomControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolBtn: {
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#334155',
  },
  toolBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  zoomPct: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#CBD5E1',
    paddingHorizontal: 4,
  },
  pdfHint: {
    fontSize: 12,
    fontWeight: '700',
    color: '#CBD5E1',
  },
  downloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2563EB',
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
  },
  downloadBtnText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  canvasWrap: {
    backgroundColor: '#020617',
    minHeight: 300,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  imageStage: {
    width: '100%',
    height: 290,
    alignItems: 'center',
    justifyContent: 'center',
  },
  imgLoader: {
    position: 'absolute',
    zIndex: 2,
  },
  previewImage: {
    width: '100%',
    height: '100%',
    borderRadius: 8,
  },
  pdfPreviewCard: {
    alignItems: 'center',
    paddingVertical: 28,
    paddingHorizontal: 20,
    gap: 10,
  },
  pdfCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F8FAFC',
    textAlign: 'center',
  },
  pdfCardSub: {
    fontSize: 12,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 17,
  },
  pdfOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
  },
  switcherStrip: {
    backgroundColor: '#0F172A',
    borderTopWidth: 1,
    borderTopColor: '#1E293B',
  },
  switcherContent: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 8,
  },
  switchPill: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#1E293B',
  },
  switchPillActive: {
    backgroundColor: '#2563EB',
  },
  switchPillText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#CBD5E1',
  },
  switchPillTextActive: {
    color: '#FFFFFF',
  },
  detailsPanel: {
    padding: 16,
    gap: 12,
  },
  detailsHeading: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748B',
    letterSpacing: 0.7,
  },
  metaCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 10,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
  },
  metaLbl: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '600',
  },
  metaVal: {
    fontSize: 12,
    color: '#0F172A',
    fontWeight: '700',
    textAlign: 'right',
    flexShrink: 1,
  },
  descBox: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
    gap: 4,
  },
  descText: {
    fontSize: 12,
    color: '#334155',
    lineHeight: 17,
  },
  warnCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  warnHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  warnTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E',
  },
  warnText: {
    fontSize: 11.5,
    color: '#92400E',
  },
  dupCard: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    padding: 12,
    gap: 6,
  },
  dupCardOverridden: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
  },
  dupTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#881337',
  },
  dupMatchRow: {
    backgroundColor: 'rgba(255,255,255,0.85)',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: '#FECDD3',
  },
  dupMatchCode: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#0F172A',
  },
  dupMatchSub: {
    fontSize: 11,
    color: '#475569',
    marginTop: 1,
  },
});
