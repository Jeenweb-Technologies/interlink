import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Clipboard,
  Platform,
  KeyboardAvoidingView,
  Image,
} from 'react-native';
import { pick, types, isErrorWithCode, errorCodes } from '@react-native-documents/picker';
import {
  ArrowLeft,
  Archive,
  Trash2,
  RotateCcw,
  Save,
  ShieldCheck,
  User,
  Calendar,
  HardDrive,
  Share2,
  KeyRound,
  Send,
  Scale,
  CheckSquare,
  X,
  Check,
  ChevronDown,
  History,
  Upload,
  GitCompare,
  MessageSquare,
  CheckCircle2,
  Shield,
  Link2,
  Users,
  Copy,
  ShieldAlert,
  FileWarning,
  Move,
} from 'lucide-react-native';
import {
  fetchDocumentDetail,
  updateDocumentMetadataApi,
  archiveDocumentApi,
  trashDocumentApi,
  restoreDocumentApi,
  purgeDocumentApi,
  moveDocumentApi,
  fetchDocumentVersions,
  uploadNewDocumentVersionApi,
  compareDocumentVersionsApi,
  restoreDocumentVersionApi,
  fetchDocumentComments,
  addDocumentCommentApi,
  resolveDocumentCommentApi,
  fetchDocumentShareLinks,
  createDocumentShareLinkApi,
  revokeDocumentShareLinkApi,
  fetchDocumentPermissionsApi,
  upsertDocumentPermissionApi,
  revokeDocumentPermissionApi,
  fetchPrincipalDirectoryApi,
  requestDocumentMfaApi,
  verifyDocumentMfaApi,
  submitDocumentAccessRequestApi,
  submitDocumentApprovalApi,
  fetchRetentionPoliciesApi,
  assignDocumentRetentionApi,
  fetchDocumentPreviewContent,
  DocItem,
  DocSpace,
  DocVersionItem,
  DocCommentItem,
  DocShareLinkItem,
  DocPermissionGrant,
  DocPrincipalDirectory,
  DocClassificationPolicy,
  DocRetentionPolicy,
} from '../../api/documentApi';
import {
  CLASSIFICATION_META,
  PRIORITY_META,
  ClassificationBadge,
  PriorityBadge,
  ScanBadge,
  formatBytes,
} from './docTheme';

type DocDetailTab = 'overview' | 'versions' | 'comments' | 'permissions';

const PERMISSION_DEFS = [
  { key: 'view', label: 'View' },
  { key: 'download_original', label: 'Download' },
  { key: 'print', label: 'Print' },
  { key: 'copy_text', label: 'Copy Text' },
  { key: 'edit', label: 'Edit' },
  { key: 'comment', label: 'Comment' },
  { key: 'share_internal', label: 'Int Share' },
  { key: 'share_external', label: 'Ext Share' },
  { key: 'upload_version', label: 'New Ver' },
  { key: 'delete', label: 'Delete' },
  { key: 'restore', label: 'Restore' },
  { key: 'manage_permissions', label: 'Manage ACL' },
  { key: 'approve', label: 'Approve' },
];

const emptyPerms = (): Record<string, boolean> =>
  PERMISSION_DEFS.reduce((acc, p) => {
    acc[p.key] = p.key === 'view';
    return acc;
  }, {} as Record<string, boolean>);

interface DocumentDetailModalProps {
  visible: boolean;
  docId: number | null;
  companyId: number;
  spaces: DocSpace[];
  canUpdateGlobal: boolean;
  canDeleteGlobal: boolean;
  onClose: () => void;
  onRefreshParent: () => void;
}

export const DocumentDetailModal: React.FC<DocumentDetailModalProps> = ({
  visible,
  docId,
  companyId,
  spaces,
  canUpdateGlobal,
  canDeleteGlobal,
  onClose,
  onRefreshParent,
}) => {
  const [loading, setLoading] = useState(true);
  const [doc, setDoc] = useState<DocItem | null>(null);
  const [permissions, setPermissions] = useState<Record<string, boolean>>({});
  const [policy, setPolicy] = useState<DocClassificationPolicy | null>(null);
  const [deniedState, setDeniedState] = useState<{
    code: string;
    message: string;
    meta?: { id: number; doc_code?: string; title?: string; owner_name?: string };
  } | null>(null);

  const [activeTab, setActiveTab] = useState<DocDetailTab>('overview');
  const [dropdown, setDropdown] = useState<string | null>(null);

  // Preview content state
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewKind, setPreviewKind] = useState<'image' | 'text' | 'quarantined' | 'unsupported' | 'other'>('other');
  const [previewImageUri, setPreviewImageUri] = useState('');
  const [previewText, setPreviewText] = useState('');
  const [previewErr, setPreviewErr] = useState('');

  // Metadata form
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [classificationKey, setClassificationKey] = useState('internal');
  const [priority, setPriority] = useState('medium');
  const [labelsText, setLabelsText] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);

  // Retention assignment
  const [retentionPolicies, setRetentionPolicies] = useState<DocRetentionPolicy[]>([]);
  const [selectedPolicyId, setSelectedPolicyId] = useState('');

  // Move Document Modal
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTargetSpaceId, setMoveTargetSpaceId] = useState<string>('');

  // Submit for Approval Modal
  const [approvalModalOpen, setApprovalModalOpen] = useState(false);
  const [directory, setDirectory] = useState<DocPrincipalDirectory>({
    users: [],
    departments: [],
    teams: [],
    projects: [],
    userTypes: [],
  });
  const [selectedApprovers, setSelectedApprovers] = useState<number[]>([]);
  const [approvalNotes, setApprovalNotes] = useState('');

  // MFA & Access Request state
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [reqPerms, setReqPerms] = useState<string[]>(['view']);
  const [reqJustification, setReqJustification] = useState('');
  const [reqSent, setReqSent] = useState(false);

  // Versions (DOC-09)
  const [versions, setVersions] = useState<DocVersionItem[]>([]);
  const [verFile, setVerFile] = useState<{ uri: string; name: string; size: number; type: string } | null>(null);
  const [verNotes, setVerNotes] = useState('');
  const [verMajor, setVerMajor] = useState(false);
  const [uploadingVer, setUploadingVer] = useState(false);
  const [compareV1, setCompareV1] = useState('');
  const [compareV2, setCompareV2] = useState('');
  const [compareResult, setCompareResult] = useState<{ left?: any; right?: any } | null>(null);

  // Comments
  const [comments, setComments] = useState<DocCommentItem[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [commentPage, setCommentPage] = useState('');
  const [postingComment, setPostingComment] = useState(false);

  // Permissions Matrix (DOC-06)
  const [grants, setGrants] = useState<DocPermissionGrant[]>([]);
  const [permPolicy, setPermPolicy] = useState<DocClassificationPolicy | null>(null);
  const [principalType, setPrincipalType] = useState<'user' | 'department' | 'team' | 'project' | 'user_type'>('user');
  const [principalId, setPrincipalId] = useState('');
  const [permMap, setPermMap] = useState<Record<string, boolean>>(emptyPerms);
  const [savingPerm, setSavingPerm] = useState(false);

  // Share Dialog (DOC-11)
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTab, setShareTab] = useState<'internal' | 'external'>('internal');
  const [shareLinks, setShareLinks] = useState<DocShareLinkItem[]>([]);
  const [shareTargetType, setShareTargetType] = useState<'user' | 'department' | 'team' | 'project'>('user');
  const [shareTargetId, setShareTargetId] = useState('');
  const [shareAllowEdit, setShareAllowEdit] = useState(false);
  const [shareRecipientEmail, setShareRecipientEmail] = useState('');
  const [shareExpiryPreset, setShareExpiryPreset] = useState<'24h' | '7d' | '30d'>('7d');
  const [sharePassword, setSharePassword] = useState('');
  const [shareMaxViews, setShareMaxViews] = useState('');
  const [shareRequireMfa, setShareRequireMfa] = useState(true);
  const [shareAllowDownload, setShareAllowDownload] = useState(false);
  const [createdSharePath, setCreatedSharePath] = useState('');
  const [savingShare, setSavingShare] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!docId || !visible) return;
    setLoading(true);
    setDeniedState(null);
    setDropdown(null);
    setPreviewImageUri('');
    setPreviewText('');
    setPreviewErr('');
    setCompareResult(null);
    try {
      const res = await fetchDocumentDetail(docId, companyId);
      if (res.success && res.document) {
        const d = res.document;
        setDoc(d);
        setPermissions(res.permissions || {});
        setPolicy(res.policy || null);
        setTitle(d.title || '');
        setDescription(d.description || '');
        setClassificationKey(d.classification_key || 'internal');
        setPriority(d.priority || 'medium');
        setLabelsText(Array.isArray(d.labels) ? d.labels.join(', ') : '');
        setSelectedPolicyId(d.retention_policy_id ? String(d.retention_policy_id) : '');
        setMoveTargetSpaceId(d.space_id ? String(d.space_id) : '');

        const [verRes, comRes, retRes, dirRes, permRes, shRes] = await Promise.all([
          fetchDocumentVersions(docId, companyId).catch(() => null),
          fetchDocumentComments(docId, companyId).catch(() => null),
          fetchRetentionPoliciesApi(companyId).catch(() => null),
          fetchPrincipalDirectoryApi(companyId).catch(() => null),
          fetchDocumentPermissionsApi(docId, companyId).catch(() => null),
          fetchDocumentShareLinks(docId, companyId).catch(() => null),
        ]);
        const vList = verRes?.versions || [];
        setVersions(vList);
        if (vList.length >= 2) {
          setCompareV1(String(vList[1].id));
          setCompareV2(String(vList[0].id));
        }
        setComments(comRes?.comments || []);
        setRetentionPolicies(retRes?.policies || []);
        if (dirRes?.directory) setDirectory(dirRes.directory);
        if (permRes?.grants) setGrants(permRes.grants);
        if (permRes?.policy) setPermPolicy(permRes.policy);
        setShareLinks(shRes?.links || []);

        // Preview detection
        const ext = String(d.extension || '').toLowerCase();
        const mime = String(d.mime_type || '').toLowerCase();
        if (d.scan_status === 'infected' || d.status === 'quarantined') {
          setPreviewKind('quarantined');
        } else if (d.is_preview_supported === 0 || d.is_preview_supported === false) {
          setPreviewKind('unsupported');
        } else if (mime.startsWith('image/') || ['.png', '.jpg', '.jpeg', '.gif', '.webp'].includes(ext)) {
          setPreviewKind('image');
          setPreviewLoading(true);
          fetchDocumentPreviewContent(d.id, 'image', mime || 'image/png', companyId)
            .then((r) => {
              if (r.success && r.dataUri) setPreviewImageUri(r.dataUri);
              else setPreviewErr(r.message || 'Unable to load image preview.');
            })
            .finally(() => setPreviewLoading(false));
        } else if (['.txt', '.md', '.csv', '.json', '.log'].includes(ext) || mime.startsWith('text/')) {
          setPreviewKind('text');
          setPreviewLoading(true);
          fetchDocumentPreviewContent(d.id, 'text', mime || 'text/plain', companyId)
            .then((r) => {
              if (r.success && typeof r.text === 'string') setPreviewText(r.text);
              else setPreviewErr(r.message || 'Unable to load text preview.');
            })
            .finally(() => setPreviewLoading(false));
        } else {
          setPreviewKind('other');
        }
      } else {
        setDoc(null);
        setDeniedState({
          code: res.code || 'PERMISSION_DENIED',
          message: res.message || 'Access restricted.',
          meta: res.documentPreviewMeta || { id: docId },
        });
      }
    } finally {
      setLoading(false);
    }
  }, [docId, visible, companyId]);

  useEffect(() => {
    if (visible && docId) {
      setActiveTab('overview');
      setOtpSent(false);
      setOtpCode('');
      setReqSent(false);
      setReqJustification('');
      setShareOpen(false);
      setApprovalModalOpen(false);
      setMoveOpen(false);
      loadDetail();
    }
  }, [visible, docId, loadDetail]);

  const canEdit = Boolean(permissions.edit || canUpdateGlobal);
  const canDelete = Boolean(permissions.delete || canDeleteGlobal);
  const canRestore = Boolean(permissions.restore || canUpdateGlobal);
  const canManagePerms = Boolean(permissions.manage_permissions || canUpdateGlobal);
  const canUploadVer = Boolean(permissions.upload_version || canUpdateGlobal);
  const canComment = Boolean(permissions.comment ?? true);
  const canShare = Boolean(permissions.share_internal || permissions.share_external || canManagePerms);

  const handleSaveMeta = async () => {
    if (!doc || !title.trim()) return;
    try {
      setSavingMeta(true);
      const res = await updateDocumentMetadataApi(
        doc.id,
        {
          title: title.trim(),
          description: description.trim(),
          classificationKey,
          priority,
          labels: labelsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        },
        companyId
      );
      if (res.success) {
        Alert.alert('Saved', 'Metadata updated.');
        loadDetail();
        onRefreshParent();
      } else {
        Alert.alert('Error', res.message || 'Failed to update metadata.');
      }
    } finally {
      setSavingMeta(false);
    }
  };

  const handleLifecycle = async (action: 'archive' | 'unarchive' | 'trash' | 'restore' | 'purge') => {
    if (!doc) return;
    let res;
    if (action === 'archive') res = await archiveDocumentApi(doc.id, true, companyId);
    else if (action === 'unarchive') res = await archiveDocumentApi(doc.id, false, companyId);
    else if (action === 'trash') res = await trashDocumentApi(doc.id, companyId);
    else if (action === 'restore') res = await restoreDocumentApi(doc.id, companyId);
    else res = await purgeDocumentApi(doc.id, companyId);

    if (res.success) {
      Alert.alert('Success', res.message || 'Document updated.');
      onRefreshParent();
      if (action === 'trash' || action === 'purge') onClose();
      else loadDetail();
    } else {
      Alert.alert('Error', res.message || 'Action failed.');
    }
  };

  const handleMoveDocument = async () => {
    if (!doc || !moveTargetSpaceId) return;
    const res = await moveDocumentApi(
      doc.id,
      { targetSpaceId: Number(moveTargetSpaceId), targetFolderId: null },
      companyId
    );
    if (res.success) {
      Alert.alert('Moved', 'Document moved to selected space.');
      setMoveOpen(false);
      onRefreshParent();
      loadDetail();
    } else {
      Alert.alert('Move Failed', res.message || 'Unable to move document.');
    }
  };

  const handlePickVersionFile = async () => {
    try {
      const picked = await pick({ type: [types.allFiles], allowMultiSelection: false });
      const f = picked?.[0];
      if (!f) return;
      setVerFile({
        uri: f.uri,
        name: f.name || 'revision',
        size: f.size || 0,
        type: f.type || 'application/octet-stream',
      });
    } catch (err) {
      if (isErrorWithCode(err) && err.code === errorCodes.OPERATION_CANCELED) return;
      Alert.alert('Picker Error', 'Unable to pick file.');
    }
  };

  const handleUploadNewVersion = async () => {
    if (!doc || !verFile) {
      Alert.alert('Select File', 'Please pick a file for the new revision.');
      return;
    }
    const fd = new FormData();
    fd.append('file', verFile as any);
    fd.append('revisionNotes', verNotes.trim() || 'Updated revision');
    fd.append('majorVersion', String(verMajor));
    try {
      setUploadingVer(true);
      const res = await uploadNewDocumentVersionApi(doc.id, fd, companyId);
      if (res.success) {
        Alert.alert('Uploaded', res.message || 'New version uploaded.');
        setVerFile(null);
        setVerNotes('');
        setVerMajor(false);
        loadDetail();
        onRefreshParent();
      } else {
        Alert.alert('Error', res.message || 'Failed to upload version.');
      }
    } finally {
      setUploadingVer(false);
    }
  };

  const handleRestoreVersion = async (versionId: number) => {
    if (!doc) return;
    const res = await restoreDocumentVersionApi(doc.id, versionId, companyId);
    if (res.success) {
      Alert.alert('Restored', res.message || 'Version restored.');
      loadDetail();
      onRefreshParent();
    } else {
      Alert.alert('Error', res.message || 'Restore failed.');
    }
  };

  const handleCompareVersions = async () => {
    if (!doc || !compareV1 || !compareV2 || compareV1 === compareV2) {
      Alert.alert('Compare', 'Select two different versions to compare.');
      return;
    }
    const res = await compareDocumentVersionsApi(doc.id, compareV1, compareV2, companyId);
    if (res.success) {
      setCompareResult({ left: res.left, right: res.right });
    } else {
      Alert.alert('Error', res.message || 'Comparison failed.');
    }
  };

  const handlePostComment = async () => {
    if (!doc || !commentBody.trim()) return;
    try {
      setPostingComment(true);
      const res = await addDocumentCommentApi(
        doc.id,
        { body: commentBody.trim(), pageNumber: commentPage ? Number(commentPage) : null },
        companyId
      );
      if (res.success) {
        setCommentBody('');
        setCommentPage('');
        const cRes = await fetchDocumentComments(doc.id, companyId);
        setComments(cRes.comments || []);
      } else {
        Alert.alert('Error', res.message || 'Failed to add comment.');
      }
    } finally {
      setPostingComment(false);
    }
  };

  const handleToggleResolveComment = async (c: DocCommentItem) => {
    if (!doc) return;
    const res = await resolveDocumentCommentApi(c.id, !c.is_resolved, companyId);
    if (res.success) {
      const cRes = await fetchDocumentComments(doc.id, companyId);
      setComments(cRes.comments || []);
    }
  };

  const applyPermPreset = (preset: 'viewer' | 'editor' | 'manager') => {
    const next = emptyPerms();
    if (preset === 'viewer') {
      next.view = true;
      next.comment = true;
    } else if (preset === 'editor') {
      next.view = true;
      next.comment = true;
      next.edit = true;
      next.upload_version = true;
      next.share_internal = true;
      next.download_original = Boolean(permPolicy?.allow_download_default);
      next.print = Boolean(permPolicy?.allow_print_default);
      next.copy_text = Boolean(permPolicy?.allow_copy_default);
    } else {
      PERMISSION_DEFS.forEach((p) => {
        next[p.key] = true;
      });
      if (!permPolicy?.allow_external_share) next.share_external = false;
    }
    setPermMap(next);
  };

  const handleSavePermission = async () => {
    if (!doc || !principalId) {
      Alert.alert('Required', 'Select a target employee, department, team, project, or role.');
      return;
    }
    try {
      setSavingPerm(true);
      const res = await upsertDocumentPermissionApi(
        doc.id,
        { principalType, principalId: Number(principalId), permissions: permMap },
        companyId
      );
      if (res.success) {
        Alert.alert('Saved', 'Granular permission saved.');
        setPrincipalId('');
        const pRes = await fetchDocumentPermissionsApi(doc.id, companyId);
        setGrants(pRes.grants || []);
      } else {
        Alert.alert('Error', res.message || 'Failed to save permission.');
      }
    } finally {
      setSavingPerm(false);
    }
  };

  const handleRevokePerm = async (permId: number) => {
    if (!doc) return;
    const res = await revokeDocumentPermissionApi(doc.id, permId, companyId);
    if (res.success) {
      Alert.alert('Revoked', 'Permission revoked immediately.');
      const pRes = await fetchDocumentPermissionsApi(doc.id, companyId);
      setGrants(pRes.grants || []);
    }
  };

  const handleDirectShareGrant = async () => {
    if (!doc || !shareTargetId) {
      Alert.alert('Required', 'Choose a recipient.');
      return;
    }
    try {
      setSavingShare(true);
      const res = await upsertDocumentPermissionApi(
        doc.id,
        {
          principalType: shareTargetType,
          principalId: Number(shareTargetId),
          permissions: {
            view: true,
            comment: true,
            edit: shareAllowEdit,
            upload_version: shareAllowEdit,
            download_original: shareAllowDownload && Boolean(policy?.allow_download_default),
          },
        },
        companyId
      );
      if (res.success) {
        Alert.alert('Shared', 'Shared internally with selected recipient.');
        setShareTargetId('');
        const pRes = await fetchDocumentPermissionsApi(doc.id, companyId);
        setGrants(pRes.grants || []);
      } else {
        Alert.alert('Error', res.message || 'Share failed.');
      }
    } finally {
      setSavingShare(false);
    }
  };

  const handleGenerateShareLink = async () => {
    if (!doc) return;
    const hours = shareExpiryPreset === '24h' ? 24 : shareExpiryPreset === '30d' ? 24 * 30 : 24 * 7;
    const expiresAt = new Date(Date.now() + hours * 3600 * 1000)
      .toISOString()
      .slice(0, 19)
      .replace('T', ' ');
    try {
      setSavingShare(true);
      const res = await createDocumentShareLinkApi(
        doc.id,
        {
          linkType: shareTab === 'external' ? 'external_authenticated' : 'internal',
          isPublicEnabled: false,
          recipientEmail: shareRecipientEmail.trim() || null,
          expiresAt,
          requireOtpMfa: shareRequireMfa,
          password: sharePassword.trim() || null,
          allowDownload: shareAllowDownload,
          maxViews: shareMaxViews ? Number(shareMaxViews) : null,
        },
        companyId
      );
      if (res.success) {
        const path = res.sharePath || '';
        setCreatedSharePath(path);
        if (path) Clipboard.setString(path);
        Alert.alert('Link Created', 'Authenticated share path generated & copied.');
        setShareRecipientEmail('');
        setSharePassword('');
        const shRes = await fetchDocumentShareLinks(doc.id, companyId);
        setShareLinks(shRes.links || []);
      } else {
        Alert.alert('Error', res.message || 'Failed to create share link.');
      }
    } finally {
      setSavingShare(false);
    }
  };

  const principalOptions =
    principalType === 'user'
      ? directory.users
      : principalType === 'department'
        ? directory.departments
        : principalType === 'team'
          ? directory.teams
          : principalType === 'project'
            ? directory.projects
            : directory.userTypes;

  const shareTargetList =
    shareTargetType === 'user'
      ? directory.users
      : shareTargetType === 'department'
        ? directory.departments
        : shareTargetType === 'team'
          ? directory.teams
          : directory.projects;

  const customMetaEntries = Object.entries(doc?.custom_metadata || {});

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalOverlay}
      >
        <View style={styles.modalSheet}>
          {/* Top Bar */}
          <View style={styles.modalHeader}>
            <TouchableOpacity style={styles.backBtn} onPress={onClose}>
              <ArrowLeft size={16} color="#2878C7" />
            </TouchableOpacity>
            <View style={{ flex: 1 }}>
              <View style={styles.kickerRow}>
                <View style={styles.codePill}>
                  <Text style={styles.codePillText}>DOC-05</Text>
                </View>
                <Text style={styles.modalTitle} numberOfLines={1}>
                  {doc?.title || deniedState?.meta?.title || 'Document Details'}
                </Text>
              </View>
              <Text style={styles.modalSub} numberOfLines={1}>
                {doc?.doc_code || deniedState?.meta?.doc_code || `DOC-${docId}`}
                {doc?.version_number ? ` • v${doc.version_number}` : ''}
                {doc?.space_name ? ` • ${doc.space_name}` : ''}
              </Text>
            </View>
            <TouchableOpacity style={styles.closeBtn} onPress={onClose}>
              <X size={20} color="#64748B" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color="#17365D" />
              <Text style={styles.mutedText}>Loading document details...</Text>
            </View>
          ) : deniedState ? (
            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
              {deniedState.code === 'MFA_REQUIRED' ? (
                <View style={styles.card}>
                  <View style={styles.rowGap}>
                    <KeyRound size={18} color="#2878C7" />
                    <Text style={styles.cardTitle}>MFA Re-Authentication Required</Text>
                  </View>
                  <Text style={styles.mutedText}>{deniedState.message}</Text>
                  {!otpSent ? (
                    <TouchableOpacity
                      style={[styles.primaryBtn, { marginTop: 10 }]}
                      onPress={async () => {
                        const r = await requestDocumentMfaApi(
                          deniedState.meta?.id || docId!,
                          'doc_view',
                          companyId
                        );
                        if (r.success) setOtpSent(true);
                        Alert.alert('OTP', r.message || 'OTP sent to your email.');
                      }}
                    >
                      <Text style={styles.primaryBtnText}>Send OTP to My Email</Text>
                    </TouchableOpacity>
                  ) : (
                    <View style={{ gap: 10, marginTop: 10 }}>
                      <TextInput
                        style={styles.input}
                        placeholder="Enter 6-digit verification code"
                        value={otpCode}
                        onChangeText={setOtpCode}
                        keyboardType="number-pad"
                      />
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={async () => {
                          const r = await verifyDocumentMfaApi(
                            deniedState.meta?.id || docId!,
                            otpCode,
                            companyId
                          );
                          if (r.success) loadDetail();
                          else Alert.alert('Invalid OTP', r.message || 'Verification failed.');
                        }}
                      >
                        <Text style={styles.primaryBtnText}>Verify &amp; Open Document</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              ) : (
                <View style={[styles.card, { borderColor: '#FDE68A' }]}>
                  <View style={styles.rowBetween}>
                    <View style={styles.codePill}>
                      <Text style={styles.codePillText}>DOC-12</Text>
                    </View>
                    <Text style={styles.linkText} onPress={onClose}>
                      Back to Document Center
                    </Text>
                  </View>
                  <Text style={[styles.cardTitle, { marginTop: 8 }]}>
                    Restricted Document — Request Access
                  </Text>
                  <Text style={styles.mutedText}>{deniedState.message}</Text>
                  {reqSent ? (
                    <View style={styles.successBanner}>
                      <Text style={styles.successBannerText}>
                        Your access request has been sent for approval.
                      </Text>
                    </View>
                  ) : (
                    <View style={{ gap: 10, marginTop: 10 }}>
                      <Text style={styles.fieldLabel}>Requested Permissions</Text>
                      <View style={styles.wrapRow}>
                        {[
                          ['view', 'View'],
                          ['comment', 'Comment'],
                          ['download_original', 'Download'],
                          ['edit', 'Edit'],
                        ].map(([k, lbl]) => {
                          const checked = reqPerms.includes(k);
                          return (
                            <TouchableOpacity
                              key={k}
                              style={[styles.checkChip, checked && styles.checkChipActive]}
                              onPress={() =>
                                setReqPerms((p) =>
                                  checked ? p.filter((x) => x !== k) : [...p, k]
                                )
                              }
                            >
                              {checked && <Check size={12} color="#17365D" />}
                              <Text style={styles.checkChipText}>{lbl}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={styles.fieldLabel}>Business Justification *</Text>
                      <TextInput
                        style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
                        multiline
                        placeholder="Explain why you require access to this document..."
                        value={reqJustification}
                        onChangeText={setReqJustification}
                      />
                      <TouchableOpacity
                        style={styles.primaryBtn}
                        onPress={async () => {
                          if (!reqJustification.trim()) {
                            Alert.alert('Required', 'Please enter a business justification.');
                            return;
                          }
                          const r = await submitDocumentAccessRequestApi(
                            deniedState.meta?.id || docId!,
                            { requestedPermissions: reqPerms, justification: reqJustification.trim() },
                            companyId
                          );
                          if (r.success) setReqSent(true);
                          else Alert.alert('Error', r.message || 'Failed to submit request.');
                        }}
                      >
                        <Send size={14} color="#FFFFFF" />
                        <Text style={styles.primaryBtnText}>Submit Access Request</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              )}
            </ScrollView>
          ) : doc ? (
            <>
              {/* Badges & Action Toolbar */}
              <View style={styles.headerMetaBar}>
                <View style={styles.wrapRow}>
                  <ClassificationBadge level={doc.classification_key} />
                  <PriorityBadge priority={doc.priority} />
                  <ScanBadge scanStatus={doc.scan_status} />
                  {Boolean(doc.is_under_legal_hold) && (
                    <View style={styles.legalHoldBadge}>
                      <Scale size={11} color="#92400E" />
                      <Text style={styles.legalHoldText}>Legal Hold Active</Text>
                    </View>
                  )}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6, marginTop: 8 }}
                >
                  {canShare && (
                    <TouchableOpacity
                      style={styles.actionPillBlueOutline}
                      onPress={() => setShareOpen(true)}
                    >
                      <Share2 size={13} color="#2878C7" />
                      <Text style={styles.actionPillBlueText}>Share</Text>
                    </TouchableOpacity>
                  )}
                  {canEdit && !doc.deleted_at && (
                    <>
                      <TouchableOpacity
                        style={styles.actionPillWhite}
                        onPress={() => setApprovalModalOpen(true)}
                      >
                        <CheckSquare size={13} color="#2878C7" />
                        <Text style={styles.actionPillDarkText}>Submit for Approval</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.actionPillWhite}
                        onPress={() => setMoveOpen(true)}
                      >
                        <Move size={13} color="#2878C7" />
                        <Text style={styles.actionPillDarkText}>Move Space</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.actionPillWhite}
                        onPress={() => handleLifecycle(doc.is_archived ? 'unarchive' : 'archive')}
                      >
                        <Archive size={13} color="#475569" />
                        <Text style={styles.actionPillDarkText}>
                          {doc.is_archived ? 'Unarchive' : 'Archive'}
                        </Text>
                      </TouchableOpacity>
                    </>
                  )}
                  {canDelete && !doc.deleted_at && (
                    <TouchableOpacity
                      style={styles.actionPillRose}
                      onPress={() => handleLifecycle('trash')}
                    >
                      <Trash2 size={13} color="#BE123C" />
                      <Text style={styles.actionPillRoseText}>Trash</Text>
                    </TouchableOpacity>
                  )}
                  {Boolean(doc.deleted_at) && canRestore && (
                    <>
                      <TouchableOpacity
                        style={styles.actionPillEmerald}
                        onPress={() => handleLifecycle('restore')}
                      >
                        <RotateCcw size={13} color="#FFFFFF" />
                        <Text style={styles.actionPillWhiteText}>Restore</Text>
                      </TouchableOpacity>
                      {canDelete && (
                        <TouchableOpacity
                          style={styles.actionPillRoseSolid}
                          onPress={() => handleLifecycle('purge')}
                        >
                          <Text style={styles.actionPillWhiteText}>Purge Forever</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </ScrollView>
              </View>

              {/* Sub-Tabs */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.subTabsScroll}
                contentContainerStyle={styles.subTabsRow}
              >
                {(
                  [
                    { key: 'overview', label: 'Overview & Preview' },
                    { key: 'versions', label: `Version History (DOC-09)` },
                    { key: 'comments', label: `Comments (${comments.length})` },
                    { key: 'permissions', label: 'Permissions Matrix (DOC-06)' },
                  ] as { key: DocDetailTab; label: string }[]
                ).map((t) => {
                  const active = activeTab === t.key;
                  return (
                    <TouchableOpacity
                      key={t.key}
                      style={[styles.subTabPill, active && styles.subTabPillActive]}
                      onPress={() => setActiveTab(t.key)}
                    >
                      <Text style={[styles.subTabText, active && styles.subTabTextActive]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              <ScrollView
                style={styles.bodyScroll}
                contentContainerStyle={styles.bodyContent}
                keyboardShouldPersistTaps="handled"
              >
                {/* TAB: OVERVIEW & PREVIEW */}
                {activeTab === 'overview' && (
                  <View style={{ gap: 14 }}>
                    {/* Protected Preview Card */}
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Protected Preview</Text>
                      {previewKind === 'quarantined' ? (
                        <View style={styles.quarantineBox}>
                          <ShieldAlert size={28} color="#E11D48" />
                          <Text style={styles.quarantineTitle}>File Quarantined</Text>
                          <Text style={styles.mutedText}>
                            {doc.scan_detail || 'Failed malware/signature inspection.'}
                          </Text>
                        </View>
                      ) : previewKind === 'unsupported' ? (
                        <View style={styles.previewPlaceholder}>
                          <FileWarning size={28} color="#D97706" />
                          <Text style={styles.cardTitle}>
                            Preview Not Supported ({doc.extension || 'Binary'})
                          </Text>
                          <Text style={styles.mutedText}>
                            {doc.original_filename} • {formatBytes(doc.size_bytes)}
                          </Text>
                        </View>
                      ) : previewLoading ? (
                        <View style={styles.previewPlaceholder}>
                          <ActivityIndicator size="small" color="#2878C7" />
                          <Text style={styles.mutedText}>Loading authenticated preview...</Text>
                        </View>
                      ) : previewKind === 'image' && previewImageUri ? (
                        <Image
                          source={{ uri: previewImageUri }}
                          style={styles.previewImage}
                          resizeMode="contain"
                        />
                      ) : previewKind === 'text' && previewText ? (
                        <View style={styles.textPreviewBox}>
                          <Text style={styles.textPreviewContent}>{previewText}</Text>
                        </View>
                      ) : (
                        <View style={styles.previewPlaceholder}>
                          <ShieldCheck size={28} color="#2878C7" />
                          <Text style={styles.cardTitle}>Encrypted Private Vault File</Text>
                          <Text style={styles.mutedText}>
                            {previewErr ||
                              `${doc.original_filename} (${formatBytes(doc.size_bytes)})`}
                          </Text>
                        </View>
                      )}
                    </View>

                    {/* File Details Card */}
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>File Details</Text>
                      <View style={styles.detailRow}>
                        <View style={styles.rowGap}>
                          <User size={13} color="#5B6573" />
                          <Text style={styles.detailKey}>Owner</Text>
                        </View>
                        <Text style={styles.detailVal}>{doc.owner_name || '—'}</Text>
                      </View>
                      <View style={styles.detailRow}>
                        <View style={styles.rowGap}>
                          <HardDrive size={13} color="#5B6573" />
                          <Text style={styles.detailKey}>Size &amp; Format</Text>
                        </View>
                        <Text style={styles.detailVal}>
                          {formatBytes(doc.size_bytes)} ({doc.extension || doc.mime_type || 'File'})
                        </Text>
                      </View>
                      <View style={styles.detailRow}>
                        <View style={styles.rowGap}>
                          <Calendar size={13} color="#5B6573" />
                          <Text style={styles.detailKey}>Updated</Text>
                        </View>
                        <Text style={styles.detailVal}>
                          {doc.updated_at ? new Date(doc.updated_at).toLocaleString() : '—'}
                        </Text>
                      </View>
                      <View style={styles.detailRow}>
                        <View style={styles.rowGap}>
                          <ShieldCheck size={13} color="#5B6573" />
                          <Text style={styles.detailKey}>Vault Security</Text>
                        </View>
                        <Text style={[styles.detailVal, { color: '#059669' }]}>
                          {doc.is_encrypted ? 'AES-256-GCM Encrypted' : 'Private Vault Isolated'}
                        </Text>
                      </View>

                      {customMetaEntries.length > 0 && (
                        <View style={styles.subDivider}>
                          <Text style={[styles.fieldLabel, { marginBottom: 4 }]}>Custom Metadata</Text>
                          {customMetaEntries.map(([k, v]) => (
                            <View key={k} style={styles.detailRow}>
                              <Text style={styles.detailKey}>{k}</Text>
                              <Text style={styles.detailVal}>{String(v)}</Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>

                    {/* Metadata & Classification Editor */}
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Metadata &amp; Classification</Text>
                      <View style={{ gap: 8 }}>
                        <Text style={styles.fieldLabel}>Title</Text>
                        <TextInput
                          style={styles.input}
                          editable={canEdit}
                          value={title}
                          onChangeText={setTitle}
                        />

                        <View style={{ flexDirection: 'row', gap: 10 }}>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>Classification</Text>
                            <TouchableOpacity
                              style={styles.selectBtn}
                              disabled={!canEdit}
                              onPress={() =>
                                setDropdown(dropdown === 'cls' ? null : 'cls')
                              }
                            >
                              <Text style={styles.selectBtnText} numberOfLines={1}>
                                {CLASSIFICATION_META[classificationKey]?.label || 'Internal'}
                              </Text>
                              <ChevronDown size={14} color="#64748B" />
                            </TouchableOpacity>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.fieldLabel}>Priority</Text>
                            <TouchableOpacity
                              style={styles.selectBtn}
                              disabled={!canEdit}
                              onPress={() => setDropdown(dropdown === 'pr' ? null : 'pr')}
                            >
                              <Text style={styles.selectBtnText} numberOfLines={1}>
                                {PRIORITY_META[priority]?.label || 'Medium'}
                              </Text>
                              <ChevronDown size={14} color="#64748B" />
                            </TouchableOpacity>
                          </View>
                        </View>

                        {dropdown === 'cls' && (
                          <View style={styles.dropdownList}>
                            {Object.entries(CLASSIFICATION_META).map(([k, c]) => (
                              <TouchableOpacity
                                key={k}
                                style={styles.dropdownOpt}
                                onPress={() => {
                                  setClassificationKey(k);
                                  setDropdown(null);
                                }}
                              >
                                <Text style={styles.dropdownOptText}>{c.label}</Text>
                                {classificationKey === k && <Check size={14} color="#17365D" />}
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                        {dropdown === 'pr' && (
                          <View style={styles.dropdownList}>
                            {Object.entries(PRIORITY_META).map(([k, c]) => (
                              <TouchableOpacity
                                key={k}
                                style={styles.dropdownOpt}
                                onPress={() => {
                                  setPriority(k);
                                  setDropdown(null);
                                }}
                              >
                                <Text style={styles.dropdownOptText}>{c.label}</Text>
                                {priority === k && <Check size={14} color="#17365D" />}
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}

                        <Text style={styles.fieldLabel}>Labels (comma separated)</Text>
                        <TextInput
                          style={styles.input}
                          editable={canEdit}
                          value={labelsText}
                          onChangeText={setLabelsText}
                        />

                        <Text style={styles.fieldLabel}>Description</Text>
                        <TextInput
                          style={[styles.input, { minHeight: 70, textAlignVertical: 'top' }]}
                          editable={canEdit}
                          multiline
                          value={description}
                          onChangeText={setDescription}
                        />

                        {canEdit && (
                          <TouchableOpacity
                            style={styles.primaryBlueBtn}
                            onPress={handleSaveMeta}
                            disabled={savingMeta}
                          >
                            <Save size={14} color="#FFFFFF" />
                            <Text style={styles.primaryBtnText}>
                              {savingMeta ? 'Saving...' : 'Save Metadata'}
                            </Text>
                          </TouchableOpacity>
                        )}
                      </View>
                    </View>

                    {/* Retention & Expiry Assignment */}
                    <View style={styles.card}>
                      <Text style={styles.cardTitle}>Retention &amp; Expiry</Text>
                      <Text style={styles.mutedText}>
                        Current expiry:{' '}
                        {doc.expires_at ? new Date(doc.expires_at).toLocaleDateString() : 'None'}
                      </Text>
                      {canEdit && (
                        <View style={{ gap: 8, marginTop: 6 }}>
                          <TouchableOpacity
                            style={styles.selectBtn}
                            onPress={() => setDropdown(dropdown === 'ret' ? null : 'ret')}
                          >
                            <Text style={styles.selectBtnText} numberOfLines={1}>
                              {selectedPolicyId
                                ? retentionPolicies.find((r) => String(r.id) === selectedPolicyId)
                                    ?.name || 'Policy Selected'
                                : 'No Retention Policy'}
                            </Text>
                            <ChevronDown size={14} color="#64748B" />
                          </TouchableOpacity>
                          {dropdown === 'ret' && (
                            <View style={styles.dropdownList}>
                              <TouchableOpacity
                                style={styles.dropdownOpt}
                                onPress={() => {
                                  setSelectedPolicyId('');
                                  setDropdown(null);
                                }}
                              >
                                <Text style={styles.dropdownOptText}>No Retention Policy</Text>
                              </TouchableOpacity>
                              {retentionPolicies.map((rp) => (
                                <TouchableOpacity
                                  key={rp.id}
                                  style={styles.dropdownOpt}
                                  onPress={() => {
                                    setSelectedPolicyId(String(rp.id));
                                    setDropdown(null);
                                  }}
                                >
                                  <Text style={styles.dropdownOptText}>
                                    {rp.name} ({rp.retention_days}d)
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                          <TouchableOpacity
                            style={styles.primaryBtn}
                            onPress={async () => {
                              const r = await assignDocumentRetentionApi(
                                doc.id,
                                selectedPolicyId ? Number(selectedPolicyId) : null,
                                companyId
                              );
                              if (r.success) {
                                Alert.alert('Updated', 'Retention schedule applied.');
                                loadDetail();
                              } else {
                                Alert.alert('Error', r.message || 'Failed to assign retention.');
                              }
                            }}
                          >
                            <Text style={styles.primaryBtnText}>Apply Retention</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </View>
                )}

                {/* TAB: VERSION HISTORY (DOC-09) */}
                {activeTab === 'versions' && (
                  <View style={{ gap: 14 }}>
                    <View style={styles.card}>
                      <View style={styles.kickerRow}>
                        <View style={styles.codePill}>
                          <Text style={styles.codePillText}>DOC-09</Text>
                        </View>
                        <Text style={styles.cardTitle}>
                          Version History ({versions.length})
                        </Text>
                      </View>

                      {versions.length >= 2 && (
                        <View style={styles.compareBox}>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <TouchableOpacity
                              style={[styles.selectBtn, { flex: 1 }]}
                              onPress={() => setDropdown(dropdown === 'v1' ? null : 'v1')}
                            >
                              <Text style={styles.selectBtnText}>
                                v{versions.find((v) => String(v.id) === compareV1)?.version_number || ''}
                              </Text>
                              <ChevronDown size={13} color="#64748B" />
                            </TouchableOpacity>
                            <Text style={styles.fieldLabel}>vs</Text>
                            <TouchableOpacity
                              style={[styles.selectBtn, { flex: 1 }]}
                              onPress={() => setDropdown(dropdown === 'v2' ? null : 'v2')}
                            >
                              <Text style={styles.selectBtnText}>
                                v{versions.find((v) => String(v.id) === compareV2)?.version_number || ''}
                              </Text>
                              <ChevronDown size={13} color="#64748B" />
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.compareBtn}
                              onPress={handleCompareVersions}
                            >
                              <GitCompare size={13} color="#FFFFFF" />
                              <Text style={styles.primaryBtnText}>Compare</Text>
                            </TouchableOpacity>
                          </View>
                          {(dropdown === 'v1' || dropdown === 'v2') && (
                            <View style={styles.dropdownList}>
                              {versions.map((v) => (
                                <TouchableOpacity
                                  key={v.id}
                                  style={styles.dropdownOpt}
                                  onPress={() => {
                                    if (dropdown === 'v1') setCompareV1(String(v.id));
                                    else setCompareV2(String(v.id));
                                    setDropdown(null);
                                  }}
                                >
                                  <Text style={styles.dropdownOptText}>
                                    v{v.version_number} — {v.original_filename}
                                  </Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                          )}
                        </View>
                      )}

                      {compareResult && (
                        <View style={styles.compareResultCard}>
                          <View style={styles.rowBetween}>
                            <Text style={styles.cardTitle}>
                              Compare v{compareResult.left?.version_number} vs v
                              {compareResult.right?.version_number}
                            </Text>
                            <TouchableOpacity onPress={() => setCompareResult(null)}>
                              <X size={15} color="#64748B" />
                            </TouchableOpacity>
                          </View>
                          {[compareResult.left, compareResult.right].map((side, idx) => (
                            <View key={idx} style={styles.compareSideBox}>
                              <Text style={styles.detailVal}>
                                v{side?.version_number}: {side?.original_filename} (
                                {formatBytes(side?.size_bytes)})
                              </Text>
                              <Text style={styles.mutedText}>
                                {side?.revision_notes || 'No notes'} • SHA: {String(side?.sha256_hash || '').slice(0, 14)}...
                              </Text>
                            </View>
                          ))}
                        </View>
                      )}

                      {canUploadVer && (
                        <View style={styles.subCardForm}>
                          <View style={styles.rowGap}>
                            <Upload size={14} color="#2878C7" />
                            <Text style={styles.cardTitle}>Upload New Revision</Text>
                          </View>
                          <TouchableOpacity style={styles.pickFileBtn} onPress={handlePickVersionFile}>
                            <Text style={styles.pickFileBtnText} numberOfLines={1}>
                              {verFile ? `${verFile.name} (${formatBytes(verFile.size)})` : 'Choose Revision File...'}
                            </Text>
                          </TouchableOpacity>
                          <TextInput
                            style={styles.input}
                            placeholder="Revision notes (e.g. Updated clause 4.2)"
                            value={verNotes}
                            onChangeText={setVerNotes}
                          />
                          <View style={styles.rowBetween}>
                            <TouchableOpacity
                              style={styles.rowGap}
                              onPress={() => setVerMajor((m) => !m)}
                            >
                              <View style={[styles.checkboxBox, verMajor && styles.checkboxBoxOn]}>
                                {verMajor && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                              </View>
                              <Text style={styles.detailVal}>Major (v+1.0)</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.primaryBtn, (!verFile || uploadingVer) && { opacity: 0.5 }]}
                              disabled={!verFile || uploadingVer}
                              onPress={handleUploadNewVersion}
                            >
                              <Text style={styles.primaryBtnText}>
                                {uploadingVer ? 'Uploading...' : 'Upload'}
                              </Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}

                      <View style={{ gap: 8, marginTop: 8 }}>
                        {versions.map((v) => (
                          <View
                            key={v.id}
                            style={[styles.versionItemCard, Boolean(v.is_current) && styles.versionItemCurrent]}
                          >
                            <View style={styles.rowBetween}>
                              <View style={styles.wrapRow}>
                                <History size={13} color="#17365D" />
                                <Text style={styles.detailVal}>v{v.version_number}</Text>
                                {Boolean(v.is_current) && (
                                  <View style={styles.currentBadge}>
                                    <Text style={styles.currentBadgeText}>CURRENT</Text>
                                  </View>
                                )}
                                <ScanBadge scanStatus={v.scan_status} />
                              </View>
                            </View>
                            <Text style={styles.detailVal}>
                              {v.original_filename} ({formatBytes(v.size_bytes)})
                            </Text>
                            <Text style={styles.mutedText}>
                              By {v.uploaded_by_name || 'User'} •{' '}
                              {v.created_at ? new Date(v.created_at).toLocaleString() : ''} •{' '}
                              {v.revision_notes || 'No notes'}
                            </Text>
                            {!v.is_current && canEdit && (
                              <TouchableOpacity
                                style={styles.restoreVerBtn}
                                onPress={() => handleRestoreVersion(v.id)}
                              >
                                <RotateCcw size={12} color="#17365D" />
                                <Text style={styles.restoreVerText}>Restore Version</Text>
                              </TouchableOpacity>
                            )}
                          </View>
                        ))}
                      </View>
                    </View>
                  </View>
                )}

                {/* TAB: COMMENTS */}
                {activeTab === 'comments' && (
                  <View style={styles.card}>
                    <View style={styles.rowGap}>
                      <MessageSquare size={15} color="#2878C7" />
                      <Text style={styles.cardTitle}>Review Comments ({comments.length})</Text>
                    </View>
                    {canComment && (
                      <View style={styles.subCardForm}>
                        <TextInput
                          style={[styles.input, { minHeight: 62, textAlignVertical: 'top' }]}
                          multiline
                          placeholder="Add review note or feedback..."
                          value={commentBody}
                          onChangeText={setCommentBody}
                        />
                        <View style={styles.rowBetween}>
                          <TextInput
                            style={[styles.input, { width: 100 }]}
                            placeholder="Page # (opt)"
                            keyboardType="number-pad"
                            value={commentPage}
                            onChangeText={setCommentPage}
                          />
                          <TouchableOpacity
                            style={[styles.primaryBtn, (!commentBody.trim() || postingComment) && { opacity: 0.5 }]}
                            disabled={!commentBody.trim() || postingComment}
                            onPress={handlePostComment}
                          >
                            <Send size={13} color="#FFFFFF" />
                            <Text style={styles.primaryBtnText}>Post</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}

                    {comments.length === 0 ? (
                      <Text style={styles.mutedText}>No comments on this document yet.</Text>
                    ) : (
                      comments.map((c) => (
                        <View
                          key={c.id}
                          style={[styles.commentCard, Boolean(c.is_resolved) && { opacity: 0.65 }]}
                        >
                          <View style={styles.rowBetween}>
                            <Text style={styles.detailVal}>{c.author_name || 'User'}</Text>
                            <View style={styles.rowGap}>
                              {Boolean(c.page_number) && (
                                <View style={styles.pageTag}>
                                  <Text style={styles.pageTagText}>p.{c.page_number}</Text>
                                </View>
                              )}
                              <TouchableOpacity
                                style={styles.rowGap}
                                onPress={() => handleToggleResolveComment(c)}
                              >
                                <CheckCircle2
                                  size={13}
                                  color={c.is_resolved ? '#059669' : '#5B6573'}
                                />
                                <Text
                                  style={{
                                    fontSize: 11,
                                    fontWeight: '700',
                                    color: c.is_resolved ? '#059669' : '#5B6573',
                                  }}
                                >
                                  {c.is_resolved ? 'Resolved' : 'Resolve'}
                                </Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                          <Text style={styles.commentBody}>{c.body}</Text>
                          <Text style={styles.mutedText}>
                            {c.created_at ? new Date(c.created_at).toLocaleString() : ''}
                          </Text>
                        </View>
                      ))
                    )}
                  </View>
                )}

                {/* TAB: PERMISSIONS MATRIX (DOC-06) */}
                {activeTab === 'permissions' && (
                  <View style={styles.card}>
                    <View style={styles.kickerRow}>
                      <View style={styles.codePill}>
                        <Text style={styles.codePillText}>DOC-06</Text>
                      </View>
                      <Text style={styles.cardTitle}>Granular Permissions Matrix</Text>
                    </View>
                    {permPolicy && (
                      <Text style={styles.mutedText}>
                        Policy ceiling: {permPolicy.display_name}
                        {permPolicy.force_rendered_preview_only
                          ? ' (Download/Print/Copy locked by tier)'
                          : ''}
                      </Text>
                    )}

                    {canManagePerms && (
                      <View style={styles.subCardForm}>
                        <View style={styles.rowGap}>
                          <Shield size={14} color="#2878C7" />
                          <Text style={styles.cardTitle}>Grant / Update Permissions</Text>
                        </View>
                        <View style={styles.wrapRow}>
                          <TouchableOpacity
                            style={styles.presetChip}
                            onPress={() => applyPermPreset('viewer')}
                          >
                            <Text style={styles.presetChipText}>Preset: Viewer</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.presetChip}
                            onPress={() => applyPermPreset('editor')}
                          >
                            <Text style={styles.presetChipText}>Preset: Editor</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.presetChip}
                            onPress={() => applyPermPreset('manager')}
                          >
                            <Text style={styles.presetChipText}>Preset: Full Control</Text>
                          </TouchableOpacity>
                        </View>

                        <View style={{ flexDirection: 'row', gap: 8 }}>
                          <TouchableOpacity
                            style={[styles.selectBtn, { flex: 1 }]}
                            onPress={() => setDropdown(dropdown === 'pt' ? null : 'pt')}
                          >
                            <Text style={styles.selectBtnText} numberOfLines={1}>
                              {principalType}
                            </Text>
                            <ChevronDown size={13} color="#64748B" />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.selectBtn, { flex: 1.5 }]}
                            onPress={() => setDropdown(dropdown === 'pid' ? null : 'pid')}
                          >
                            <Text style={styles.selectBtnText} numberOfLines={1}>
                              {principalId
                                ? principalOptions.find((o) => String(o.id) === principalId)?.name ||
                                  'Selected'
                                : `Select ${principalType}...`}
                            </Text>
                            <ChevronDown size={13} color="#64748B" />
                          </TouchableOpacity>
                        </View>

                        {dropdown === 'pt' && (
                          <View style={styles.dropdownList}>
                            {(['user', 'department', 'team', 'project', 'user_type'] as const).map((pt) => (
                              <TouchableOpacity
                                key={pt}
                                style={styles.dropdownOpt}
                                onPress={() => {
                                  setPrincipalType(pt);
                                  setPrincipalId('');
                                  setDropdown(null);
                                }}
                              >
                                <Text style={styles.dropdownOptText}>{pt}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                        {dropdown === 'pid' && (
                          <View style={styles.dropdownList}>
                            {principalOptions.map((o) => (
                              <TouchableOpacity
                                key={o.id}
                                style={styles.dropdownOpt}
                                onPress={() => {
                                  setPrincipalId(String(o.id));
                                  setDropdown(null);
                                }}
                              >
                                <Text style={styles.dropdownOptText}>{o.name}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}

                        <View style={styles.wrapRow}>
                          {PERMISSION_DEFS.map((p) => {
                            const on = Boolean(permMap[p.key]);
                            return (
                              <TouchableOpacity
                                key={p.key}
                                style={[styles.permChip, on && styles.permChipOn]}
                                onPress={() => setPermMap((prev) => ({ ...prev, [p.key]: !on }))}
                              >
                                <Text style={[styles.permChipText, on && { color: '#17365D' }]}>
                                  {p.label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>

                        <TouchableOpacity
                          style={styles.primaryBtn}
                          disabled={savingPerm}
                          onPress={handleSavePermission}
                        >
                          <Text style={styles.primaryBtnText}>
                            {savingPerm ? 'Saving...' : 'Save Principal Grant'}
                          </Text>
                        </TouchableOpacity>
                      </View>
                    )}

                    <View style={{ gap: 8, marginTop: 8 }}>
                      {grants.length === 0 ? (
                        <Text style={styles.mutedText}>No explicit ACL overrides configured yet.</Text>
                      ) : (
                        grants.map((g) => (
                          <View key={g.id} style={styles.grantCard}>
                            <View style={styles.rowBetween}>
                              <Text style={styles.detailVal}>
                                {g.principal_type === 'user'
                                  ? `${g.user_name || 'User'}`
                                  : g.principal_type === 'department'
                                    ? `Dept: ${g.department_name || g.principal_id}`
                                    : g.principal_type === 'team'
                                      ? `Team: ${g.team_name || g.principal_id}`
                                      : g.principal_type === 'project'
                                        ? `Project: ${g.project_name || g.principal_id}`
                                        : `Role: ${g.user_type_name || g.principal_id}`}
                              </Text>
                              {canManagePerms && (
                                <TouchableOpacity onPress={() => handleRevokePerm(g.id)}>
                                  <Trash2 size={14} color="#E11D48" />
                                </TouchableOpacity>
                              )}
                            </View>
                            <Text style={styles.mutedText}>
                              Active:{' '}
                              {PERMISSION_DEFS.filter((pd) => Boolean(g[pd.key] || g.permissions?.[pd.key]))
                                .map((pd) => pd.label)
                                .join(', ') || 'View'}
                            </Text>
                          </View>
                        ))
                      )}
                    </View>
                  </View>
                )}
              </ScrollView>
            </>
          ) : null}
        </View>
      </KeyboardAvoidingView>

      {/* SUB-MODAL: DOC-11 SHARE DIALOG */}
      <Modal visible={shareOpen} transparent animationType="slide" onRequestClose={() => setShareOpen(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <View style={{ flex: 1 }}>
                <View style={styles.kickerRow}>
                  <View style={styles.codePill}>
                    <Text style={styles.codePillText}>DOC-11</Text>
                  </View>
                  <Text style={styles.modalTitle}>Share Document</Text>
                </View>
                <Text style={styles.modalSub} numberOfLines={1}>
                  {doc?.title}
                </Text>
              </View>
              <TouchableOpacity style={styles.closeBtn} onPress={() => setShareOpen(false)}>
                <X size={20} color="#64748B" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.bodyScroll} contentContainerStyle={styles.bodyContent}>
              <View style={styles.infoBanner}>
                <Text style={styles.mutedText}>
                  Public unauthenticated links are disabled by default. All links enforce auth, expiry, and optional MFA.
                </Text>
              </View>

              <View style={[styles.wrapRow, { marginVertical: 10 }]}>
                <TouchableOpacity
                  style={[styles.subTabPill, shareTab === 'internal' && styles.subTabPillActive]}
                  onPress={() => setShareTab('internal')}
                >
                  <Users size={13} color={shareTab === 'internal' ? '#FFFFFF' : '#5B6573'} />
                  <Text style={[styles.subTabText, shareTab === 'internal' && styles.subTabTextActive]}>
                    Internal Users
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.subTabPill, shareTab === 'external' && styles.subTabPillActive]}
                  onPress={() => setShareTab('external')}
                >
                  <Link2 size={13} color={shareTab === 'external' ? '#FFFFFF' : '#5B6573'} />
                  <Text style={[styles.subTabText, shareTab === 'external' && styles.subTabTextActive]}>
                    External Link
                  </Text>
                </TouchableOpacity>
              </View>

              {shareTab === 'internal' && (
                <View style={styles.subCardForm}>
                  <Text style={styles.cardTitle}>Grant Direct Access</Text>
                  <TouchableOpacity
                    style={styles.selectBtn}
                    onPress={() => setDropdown(dropdown === 'st' ? null : 'st')}
                  >
                    <Text style={styles.selectBtnText}>{shareTargetType}</Text>
                    <ChevronDown size={14} color="#64748B" />
                  </TouchableOpacity>
                  {dropdown === 'st' && (
                    <View style={styles.dropdownList}>
                      {(['user', 'department', 'team', 'project'] as const).map((t) => (
                        <TouchableOpacity
                          key={t}
                          style={styles.dropdownOpt}
                          onPress={() => {
                            setShareTargetType(t);
                            setShareTargetId('');
                            setDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptText}>{t}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <TouchableOpacity
                    style={styles.selectBtn}
                    onPress={() => setDropdown(dropdown === 'sid' ? null : 'sid')}
                  >
                    <Text style={styles.selectBtnText} numberOfLines={1}>
                      {shareTargetId
                        ? shareTargetList.find((x) => String(x.id) === shareTargetId)?.name || 'Selected'
                        : 'Choose recipient...'}
                    </Text>
                    <ChevronDown size={14} color="#64748B" />
                  </TouchableOpacity>
                  {dropdown === 'sid' && (
                    <View style={styles.dropdownList}>
                      {shareTargetList.map((o) => (
                        <TouchableOpacity
                          key={o.id}
                          style={styles.dropdownOpt}
                          onPress={() => {
                            setShareTargetId(String(o.id));
                            setDropdown(null);
                          }}
                        >
                          <Text style={styles.dropdownOptText}>{o.name}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  )}

                  <TouchableOpacity
                    style={styles.rowGap}
                    onPress={() => setShareAllowEdit((v) => !v)}
                  >
                    <View style={[styles.checkboxBox, shareAllowEdit && styles.checkboxBoxOn]}>
                      {shareAllowEdit && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                    </View>
                    <Text style={styles.detailVal}>Allow editing &amp; new versions</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryBlueBtn}
                    disabled={savingShare}
                    onPress={handleDirectShareGrant}
                  >
                    <Text style={styles.primaryBtnText}>Share Now</Text>
                  </TouchableOpacity>
                </View>
              )}

              {/* Link Form */}
              <View style={[styles.card, { marginTop: 12 }]}>
                <Text style={styles.cardTitle}>
                  {shareTab === 'external'
                    ? 'Create Authenticated External Link'
                    : 'Create Internal Tracked Share Link'}
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Recipient email (optional restriction)"
                  value={shareRecipientEmail}
                  onChangeText={setShareRecipientEmail}
                />
                <View style={styles.wrapRow}>
                  {(['24h', '7d', '30d'] as const).map((ex) => (
                    <TouchableOpacity
                      key={ex}
                      style={[styles.presetChip, shareExpiryPreset === ex && styles.permChipOn]}
                      onPress={() => setShareExpiryPreset(ex)}
                    >
                      <Text style={styles.presetChipText}>{ex}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <TextInput
                  style={styles.input}
                  placeholder="Link password (optional)"
                  secureTextEntry
                  value={sharePassword}
                  onChangeText={setSharePassword}
                />
                <TextInput
                  style={styles.input}
                  placeholder="Max views (optional)"
                  keyboardType="number-pad"
                  value={shareMaxViews}
                  onChangeText={setShareMaxViews}
                />
                <TouchableOpacity
                  style={styles.rowGap}
                  onPress={() => setShareRequireMfa((v) => !v)}
                >
                  <View style={[styles.checkboxBox, shareRequireMfa && styles.checkboxBoxOn]}>
                    {shareRequireMfa && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                  </View>
                  <Text style={styles.detailVal}>Require MFA OTP</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.rowGap}
                  onPress={() => setShareAllowDownload((v) => !v)}
                >
                  <View style={[styles.checkboxBox, shareAllowDownload && styles.checkboxBoxOn]}>
                    {shareAllowDownload && <Check size={11} color="#FFFFFF" strokeWidth={3} />}
                  </View>
                  <Text style={styles.detailVal}>Allow download</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  disabled={savingShare}
                  onPress={handleGenerateShareLink}
                >
                  <Text style={styles.primaryBtnText}>Generate Share Link</Text>
                </TouchableOpacity>

                {Boolean(createdSharePath) && (
                  <View style={styles.successBanner}>
                    <Text style={styles.successBannerText} numberOfLines={1}>
                      {createdSharePath}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        Clipboard.setString(createdSharePath);
                        Alert.alert('Copied', 'Share path copied.');
                      }}
                    >
                      <Copy size={14} color="#065F46" />
                    </TouchableOpacity>
                  </View>
                )}
              </View>

              <View style={[styles.card, { marginTop: 12 }]}>
                <Text style={styles.cardTitle}>Active &amp; Past Share Links ({shareLinks.length})</Text>
                {shareLinks.length === 0 ? (
                  <Text style={styles.mutedText}>No share links generated yet.</Text>
                ) : (
                  shareLinks.map((lnk) => (
                    <View key={lnk.id} style={styles.grantCard}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.detailVal}>
                          {String(lnk.link_type || 'internal').replace('_', ' ')}
                          {lnk.recipient_email ? ` • ${lnk.recipient_email}` : ''}
                        </Text>
                        {!lnk.revoked_at && (
                          <TouchableOpacity
                            onPress={async () => {
                              await revokeDocumentShareLinkApi(doc!.id, lnk.id, companyId);
                              const shRes = await fetchDocumentShareLinks(doc!.id, companyId);
                              setShareLinks(shRes.links || []);
                            }}
                          >
                            <Trash2 size={14} color="#E11D48" />
                          </TouchableOpacity>
                        )}
                      </View>
                      <Text style={styles.mutedText}>
                        Views: {lnk.view_count || 0}
                        {lnk.max_views ? `/${lnk.max_views}` : ''} • Expires:{' '}
                        {lnk.expires_at ? new Date(lnk.expires_at).toLocaleDateString() : 'Never'}
                        {lnk.revoked_at ? ' • REVOKED' : ''}
                      </Text>
                    </View>
                  ))
                )}
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* SUB-MODAL: SUBMIT FOR MULTI-STAGE APPROVAL */}
      <Modal
        visible={approvalModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setApprovalModalOpen(false)}
      >
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Submit for Multi-Stage Approval</Text>
              <TouchableOpacity onPress={() => setApprovalModalOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <Text style={styles.mutedText}>Select approvers in sequential review order:</Text>
            <ScrollView style={{ maxHeight: 180, marginVertical: 8 }}>
              {directory.users.map((u) => {
                const checked = selectedApprovers.includes(u.id);
                return (
                  <TouchableOpacity
                    key={u.id}
                    style={styles.dropdownOpt}
                    onPress={() =>
                      setSelectedApprovers((prev) =>
                        checked ? prev.filter((x) => x !== u.id) : [...prev, u.id]
                      )
                    }
                  >
                    <Text style={styles.dropdownOptText}>
                      {u.name} {u.email ? `(${u.email})` : ''}
                    </Text>
                    {checked && <Check size={14} color="#17365D" />}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
            <TextInput
              style={[styles.input, { minHeight: 60, marginBottom: 10 }]}
              multiline
              placeholder="Review instructions / notes..."
              value={approvalNotes}
              onChangeText={setApprovalNotes}
            />
            <TouchableOpacity
              style={styles.primaryBtn}
              onPress={async () => {
                if (!doc || selectedApprovers.length === 0) {
                  Alert.alert('Select Approvers', 'Select at least one approver.');
                  return;
                }
                const res = await submitDocumentApprovalApi(
                  doc.id,
                  { approverIds: selectedApprovers, notes: approvalNotes },
                  companyId
                );
                if (res.success) {
                  Alert.alert('Submitted', 'Submitted for multi-stage approval.');
                  setApprovalModalOpen(false);
                  setSelectedApprovers([]);
                  setApprovalNotes('');
                  loadDetail();
                } else {
                  Alert.alert('Error', res.message || 'Failed to submit.');
                }
              }}
            >
              <Text style={styles.primaryBtnText}>Submit Workflow</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* SUB-MODAL: MOVE DOCUMENT TO ANOTHER SPACE */}
      <Modal visible={moveOpen} transparent animationType="fade" onRequestClose={() => setMoveOpen(false)}>
        <View style={styles.centerOverlay}>
          <View style={styles.promptCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardTitle}>Move Document Space</Text>
              <TouchableOpacity onPress={() => setMoveOpen(false)}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>
            <ScrollView style={{ maxHeight: 200, marginVertical: 10 }}>
              {spaces.map((sp) => (
                <TouchableOpacity
                  key={sp.id}
                  style={styles.dropdownOpt}
                  onPress={() => setMoveTargetSpaceId(String(sp.id))}
                >
                  <Text style={styles.dropdownOptText}>{sp.name}</Text>
                  {moveTargetSpaceId === String(sp.id) && <Check size={14} color="#17365D" />}
                </TouchableOpacity>
              ))}
            </ScrollView>
            <TouchableOpacity style={styles.primaryBtn} onPress={handleMoveDocument}>
              <Text style={styles.primaryBtnText}>Move Here</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </Modal>
  );
};

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#F6F8FB',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: '93%',
    overflow: 'hidden',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    gap: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtn: {
    padding: 4,
  },
  kickerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  codePill: {
    backgroundColor: '#17365D',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  codePillText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  modalTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#17212F',
    flex: 1,
  },
  modalSub: {
    fontSize: 11,
    color: '#5B6573',
    marginTop: 2,
  },
  headerMetaBar: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  subTabsScroll: {
    maxHeight: 48,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  subTabsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  subTabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  subTabPillActive: {
    backgroundColor: '#17365D',
    borderColor: '#17365D',
  },
  subTabText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#5B6573',
  },
  subTabTextActive: {
    color: '#FFFFFF',
  },
  bodyScroll: {
    flex: 1,
  },
  bodyContent: {
    padding: 14,
    paddingBottom: 36,
  },
  centerBox: {
    padding: 40,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    gap: 8,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#17212F',
  },
  mutedText: {
    fontSize: 11.5,
    color: '#5B6573',
    lineHeight: 16,
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    alignItems: 'center',
  },
  rowGap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  legalHoldBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  legalHoldText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#92400E',
  },
  actionPillBlueOutline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  actionPillBlueText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17365D',
  },
  actionPillWhite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  actionPillDarkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17212F',
  },
  actionPillRose: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#FECDD3',
    backgroundColor: '#FFF1F2',
  },
  actionPillRoseText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#BE123C',
  },
  actionPillEmerald: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#059669',
  },
  actionPillRoseSolid: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: '#E11D48',
  },
  actionPillWhiteText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  quarantineBox: {
    backgroundColor: '#FFF1F2',
    borderWidth: 1,
    borderColor: '#FECDD3',
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    gap: 6,
  },
  quarantineTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#9F1239',
  },
  previewPlaceholder: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 22,
    alignItems: 'center',
    gap: 6,
  },
  previewImage: {
    width: '100%',
    height: 240,
    borderRadius: 12,
    backgroundColor: '#F6F8FB',
  },
  textPreviewBox: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    maxHeight: 240,
  },
  textPreviewContent: {
    fontSize: 11.5,
    color: '#17212F',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  detailKey: {
    fontSize: 12,
    color: '#5B6573',
  },
  detailVal: {
    fontSize: 12,
    fontWeight: '700',
    color: '#17212F',
  },
  subDivider: {
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    paddingTop: 8,
    marginTop: 4,
  },
  fieldLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#17212F',
  },
  input: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    fontSize: 12,
    color: '#17212F',
  },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  selectBtnText: {
    fontSize: 12,
    color: '#17212F',
    fontWeight: '600',
    flex: 1,
  },
  dropdownList: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    maxHeight: 160,
  },
  dropdownOpt: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  dropdownOptText: {
    fontSize: 12,
    color: '#17212F',
  },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#17365D',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  primaryBlueBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#2878C7',
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 14,
  },
  primaryBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  subCardForm: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 14,
    padding: 12,
    gap: 8,
  },
  compareBox: {
    gap: 6,
    marginTop: 4,
  },
  compareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#2878C7',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  compareResultCard: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 12,
    padding: 10,
    gap: 6,
  },
  compareSideBox: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    padding: 8,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  pickFileBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#2878C7',
    borderRadius: 10,
    padding: 10,
    alignItems: 'center',
  },
  pickFileBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#2878C7',
  },
  checkboxBox: {
    width: 17,
    height: 17,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#CBD5E1',
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxBoxOn: {
    backgroundColor: '#2878C7',
    borderColor: '#2878C7',
  },
  versionItemCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 12,
    gap: 4,
  },
  versionItemCurrent: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2878C7',
  },
  currentBadge: {
    backgroundColor: '#2878C7',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
  },
  currentBadgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  restoreVerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 5,
    marginTop: 4,
  },
  restoreVerText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#17365D',
  },
  commentCard: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    padding: 10,
    gap: 4,
  },
  commentBody: {
    fontSize: 12,
    color: '#17212F',
  },
  pageTag: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  pageTagText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#2878C7',
  },
  presetChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  presetChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#17212F',
  },
  permChip: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  permChipOn: {
    backgroundColor: '#EFF6FF',
    borderColor: '#2878C7',
  },
  permChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#5B6573',
  },
  grantCard: {
    backgroundColor: '#F6F8FB',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
    gap: 4,
  },
  infoBanner: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    padding: 10,
  },
  successBanner: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    borderRadius: 10,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  successBannerText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#065F46',
    flex: 1,
  },
  linkText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#2878C7',
  },
  checkChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
  },
  checkChipActive: {
    borderColor: '#2878C7',
    backgroundColor: '#EFF6FF',
  },
  checkChipText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#17212F',
  },
  centerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 18,
  },
  promptCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 16,
  },
});
