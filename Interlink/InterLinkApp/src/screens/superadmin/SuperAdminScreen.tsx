import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  ActivityIndicator,
  Modal,
  Alert,
  Clipboard,
  Platform,
  StatusBar,
  RefreshControl,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Building,
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  Plus,
  RefreshCw,
  Search,
  Eye,
  Check,
  X,
  Copy,
  LogOut,
  Sparkles,
  Shield,
} from 'lucide-react-native';
import {
  DeveloperStats,
  SuperAdminOrganization,
  CreatedCredentials,
  getDeveloperStats,
  getAllOrganizations,
  updateOrganizationStatus,
  createOrganization,
} from '../../api/superadminApi';
import { useAuthStore } from '../../store/authStore';
import { isSuperAdminRole } from '../../store/permissionStore';
import { NoPermissionView } from '../../components/common/NoPermissionView';

const getInitials = (name?: string) => {
  if (!name) return 'SA';
  return name
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
};

const getGreeting = () => {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
};

export const SuperAdminScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const { user, logout } = useAuthStore();
  const isAuthorizedSuperAdmin = isSuperAdminRole(user?.role);

  const statusBarHeight = Platform.OS === 'android' ? (StatusBar.currentHeight || 28) : insets.top;
  const topPadding = Math.max(statusBarHeight, insets.top, Platform.OS === 'android' ? 24 : 36) + 8;
  const bottomPadding = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16) + 16;

  // Data State
  const [stats, setStats] = useState<DeveloperStats>({
    total_orgs: 0,
    pending_orgs: 0,
    approved_orgs: 0,
    rejected_orgs: 0,
    suspended_orgs: 0,
    total_users: 0,
    total_companies: 0,
    total_projects: 0,
  });
  const [organizations, setOrganizations] = useState<SuperAdminOrganization[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Filters & Search
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'suspended' | 'rejected'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals State
  const [selectedOrg, setSelectedOrg] = useState<SuperAdminOrganization | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [createdCredentials, setCreatedCredentials] = useState<CreatedCredentials | null>(null);
  const [actionLoadingId, setActionLoadingId] = useState<number | null>(null);

  // Create Form State
  const [createOrgName, setCreateOrgName] = useState('');
  const [createCompanyName, setCreateCompanyName] = useState('');
  const [createAdminName, setCreateAdminName] = useState('');
  const [createAdminEmail, setCreateAdminEmail] = useState('');
  const [createAdminUsername, setCreateAdminUsername] = useState('');
  const [createAdminPhone, setCreateAdminPhone] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createInitialStatus, setCreateInitialStatus] = useState<'approved' | 'pending'>('approved');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmittingCreate, setIsSubmittingCreate] = useState(false);

  // Fetch Stats and Organizations
  const loadData = useCallback(async (isPull = false) => {
    if (!isAuthorizedSuperAdmin) {
      setLoading(false);
      setRefreshing(false);
      return;
    }
    try {
      if (!isPull) setLoading(true);
      const [statsRes, orgsRes] = await Promise.all([
        getDeveloperStats().catch(() => null),
        getAllOrganizations('all').catch(() => null),
      ]);

      if (statsRes?.success && statsRes.stats) {
        setStats(statsRes.stats);
      }
      if (orgsRes?.success && orgsRes.organizations) {
        setOrganizations(orgsRes.organizations);
      }
    } catch (err) {
      console.error('Error fetching developer data:', err);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAuthorizedSuperAdmin]);

  useEffect(() => {
    if (isAuthorizedSuperAdmin) {
      loadData();
    } else {
      setLoading(false);
    }
  }, [isAuthorizedSuperAdmin, loadData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadData(true);
  }, [loadData]);

  // Update Organization Status
  const handleStatusUpdate = async (
    orgId: number,
    newStatus: 'approved' | 'rejected' | 'suspended' | 'pending',
    orgName: string
  ) => {
    const actionLabel =
      newStatus === 'approved'
        ? 'Approve'
        : newStatus === 'rejected'
        ? 'Reject'
        : newStatus === 'suspended'
        ? 'Suspend'
        : 'Set to Pending';

    Alert.alert(
      `${actionLabel} Organization`,
      `Are you sure you want to change "${orgName}" status to "${newStatus}"?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: actionLabel,
          style: newStatus === 'rejected' || newStatus === 'suspended' ? 'destructive' : 'default',
          onPress: async () => {
            try {
              setActionLoadingId(orgId);
              const res = await updateOrganizationStatus(orgId, newStatus);
              if (res.success) {
                Alert.alert('Status Updated', res.message || `Organization marked as ${newStatus}.`);
                setOrganizations((prev) =>
                  prev.map((o) => (o.id === orgId ? { ...o, status: newStatus } : o))
                );
                if (selectedOrg && selectedOrg.id === orgId) {
                  setSelectedOrg((prev) => (prev ? { ...prev, status: newStatus } : null));
                }
                loadData(true);
              } else {
                Alert.alert('Update Failed', res.message || 'Could not update status');
              }
            } catch (err: any) {
              Alert.alert('Error', err.message || 'Status update failed');
            } finally {
              setActionLoadingId(null);
            }
          },
        },
      ]
    );
  };

  // Generate Secure Password
  const handleGeneratePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let pwd = '';
    for (let i = 0; i < 12; i++) {
      pwd += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    setCreatePassword(pwd);
    setShowPassword(true);
  };

  // Submit Create Client Organization
  const handleCreateOrganization = async () => {
    if (!createOrgName.trim()) {
      Alert.alert('Validation Error', 'Please enter Organization Name');
      return;
    }
    if (!createAdminName.trim()) {
      Alert.alert('Validation Error', 'Please enter Administrator Name');
      return;
    }
    if (!createAdminEmail.trim()) {
      Alert.alert('Validation Error', 'Please enter Administrator Email');
      return;
    }
    if (!createPassword) {
      Alert.alert('Validation Error', 'Please provide or generate a Password');
      return;
    }

    try {
      setIsSubmittingCreate(true);
      const payload = {
        orgName: createOrgName.trim(),
        companyName: createCompanyName.trim() || undefined,
        name: createAdminName.trim(),
        username: createAdminUsername.trim() || undefined,
        email: createAdminEmail.trim(),
        password: createPassword,
        mob_no: createAdminPhone.trim() || undefined,
        status: createInitialStatus,
      };

      const res = await createOrganization(payload);
      if (res.success && res.credentials) {
        setCreatedCredentials(res.credentials);
        loadData(true);
      } else {
        Alert.alert('Creation Failed', res.message || 'Could not provision organization');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Provisioning failed');
    } finally {
      setIsSubmittingCreate(false);
    }
  };

  // Copy Credentials to Clipboard
  const handleCopyCredentials = () => {
    if (!createdCredentials) return;
    const text = `--- InterLink Tenant Credentials ---\nOrganization: ${createdCredentials.orgName}\nAdministrator: ${createdCredentials.adminName}\nEmail: ${createdCredentials.email}\nUsername: ${createdCredentials.username}\nPassword: ${createdCredentials.password}\nStatus: ${createdCredentials.status}\n-----------------------------------`;
    Clipboard.setString(text);
    Alert.alert('Copied!', 'Account credentials copied to clipboard.');
  };

  // Reset Create Form
  const resetCreateForm = () => {
    setCreateOrgName('');
    setCreateCompanyName('');
    setCreateAdminName('');
    setCreateAdminEmail('');
    setCreateAdminUsername('');
    setCreateAdminPhone('');
    setCreatePassword('');
    setCreateInitialStatus('approved');
    setCreatedCredentials(null);
    setIsCreateModalOpen(false);
  };

  // Filtered Organizations
  const filteredOrganizations = useMemo(() => {
    return organizations.filter((org) => {
      if (statusFilter !== 'all' && org.status !== statusFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchName = org.name?.toLowerCase().includes(q);
        const matchComp = org.primary_company_name?.toLowerCase().includes(q);
        const matchEmail = org.admin_email?.toLowerCase().includes(q);
        const matchAdmin = org.admin_name?.toLowerCase().includes(q);
        if (!matchName && !matchComp && !matchEmail && !matchAdmin) {
          return false;
        }
      }
      return true;
    });
  }, [organizations, statusFilter, searchQuery]);

  // Sign out handler
  const handleSignOut = () => {
    Alert.alert('Sign Out', 'Are you sure you want to sign out from the Superadmin Console?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign Out',
        style: 'destructive',
        onPress: () => logout(),
      },
    ]);
  };

  const displayName = user?.name ? user.name.split(' ')[0] : 'Super Admin';

  if (!isAuthorizedSuperAdmin) {
    return (
      <NoPermissionView
        moduleName="Super Admin Console"
        headerTitle="Super Admin"
      />
    );
  }

  return (
    <View style={styles.screenContainer}>
      <StatusBar barStyle="dark-content" />

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 1. HEADER (HOMESCREEN TYPE UI)                                      */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <View style={[styles.stickyHeaderContainer, { paddingTop: topPadding }]}>
        <View style={styles.headerRow}>
          <View style={styles.headerLeft}>
            <Text style={styles.greetingSubtitle}>{getGreeting()} • Superadmin Scope</Text>
            <Text style={styles.greetingTitle}>Hello, {displayName} 👋</Text>
            <Text style={styles.greetingDesc}>
              Platform tenant management & developer control panel
            </Text>
          </View>

          <View style={styles.headerRight}>
            {/* Avatar Container (Press disabled) */}
            <View style={styles.avatarContainer}>
              <Text style={styles.avatarInitialsText}>
                {getInitials(user?.name || user?.username || 'SA')}
              </Text>
            </View>

            {/* Sign Out Button on Avatar Right Side */}
            <TouchableOpacity
              style={styles.headerLogoutBtn}
              onPress={handleSignOut}
              activeOpacity={0.7}
              accessibilityLabel="Sign Out"
            >
              <LogOut size={18} color="#EF4444" strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.screenScroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomPadding }]}
        showsVerticalScrollIndicator={true}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor="#2563EB"
            colors={['#2563EB']}
          />
        }
      >
        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 2. 4 KPI COUNTERS GRID                                             */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <View style={styles.kpiGrid}>
          {/* Card 1: Awaiting Approval */}
          <TouchableOpacity
            style={[
              styles.kpiCard,
              statusFilter === 'pending' && styles.kpiCardActiveAmber,
            ]}
            onPress={() => setStatusFilter(statusFilter === 'pending' ? 'all' : 'pending')}
            activeOpacity={0.7}
          >
            <View style={styles.kpiCardTop}>
              <Text style={[styles.kpiCardLabel, { color: '#D97706' }]}>AWAITING APPROVAL</Text>
              <View style={[styles.kpiIconCircle, { backgroundColor: '#FEF3C7' }]}>
                <Clock size={16} color="#D97706" strokeWidth={2.2} />
              </View>
            </View>
            <Text style={styles.kpiCardValue}>{stats.pending_orgs || 0}</Text>
            <Text style={[styles.kpiCardSub, { color: '#D97706' }]} numberOfLines={1}>
              Needs developer review
            </Text>
          </TouchableOpacity>

          {/* Card 2: Approved Orgs */}
          <TouchableOpacity
            style={[
              styles.kpiCard,
              statusFilter === 'approved' && styles.kpiCardActiveGreen,
            ]}
            onPress={() => setStatusFilter(statusFilter === 'approved' ? 'all' : 'approved')}
            activeOpacity={0.7}
          >
            <View style={styles.kpiCardTop}>
              <Text style={[styles.kpiCardLabel, { color: '#059669' }]}>APPROVED ORGS</Text>
              <View style={[styles.kpiIconCircle, { backgroundColor: '#D1FAE5' }]}>
                <CheckCircle2 size={16} color="#059669" strokeWidth={2.2} />
              </View>
            </View>
            <Text style={styles.kpiCardValue}>{stats.approved_orgs || 0}</Text>
            <Text style={[styles.kpiCardSub, { color: '#059669' }]} numberOfLines={1}>
              Active in platform
            </Text>
          </TouchableOpacity>

          {/* Card 3: Total Companies */}
          <View style={styles.kpiCard}>
            <View style={styles.kpiCardTop}>
              <Text style={[styles.kpiCardLabel, { color: '#2563EB' }]}>TOTAL COMPANIES</Text>
              <View style={[styles.kpiIconCircle, { backgroundColor: '#DBEAFE' }]}>
                <Building size={16} color="#2563EB" strokeWidth={2.2} />
              </View>
            </View>
            <Text style={styles.kpiCardValue}>{stats.total_companies || 0}</Text>
            <Text style={styles.kpiCardSub} numberOfLines={1}>
              Across all tenants
            </Text>
          </View>

          {/* Card 4: Total Users */}
          <View style={styles.kpiCard}>
            <View style={styles.kpiCardTop}>
              <Text style={[styles.kpiCardLabel, { color: '#7C3AED' }]}>TOTAL USERS</Text>
              <View style={[styles.kpiIconCircle, { backgroundColor: '#EDE9FE' }]}>
                <Users size={16} color="#7C3AED" strokeWidth={2.2} />
              </View>
            </View>
            <Text style={styles.kpiCardValue}>{stats.total_users || 0}</Text>
            <Text style={styles.kpiCardSub} numberOfLines={1}>
              Global registered
            </Text>
          </View>
        </View>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 3. NEW SECTION: TITLE "ORGANIZATION" + RIGHT SIDE "+ CREATE ORG"    */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <View style={styles.organizationSectionHeader}>
          <View style={styles.organizationTitleWrap}>
            <Text style={styles.organizationSectionTitle}>Organization</Text>
            <View style={styles.organizationCountPill}>
              <Text style={styles.organizationCountPillText}>
                {filteredOrganizations.length}
              </Text>
            </View>
          </View>

          <TouchableOpacity
            style={styles.createOrgBtn}
            onPress={() => {
              resetCreateForm();
              setIsCreateModalOpen(true);
            }}
            activeOpacity={0.82}
          >
            <Plus size={16} color="#FFFFFF" strokeWidth={2.5} />
            <Text style={styles.createOrgBtnText}>Create Org</Text>
          </TouchableOpacity>
        </View>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 4. SEARCH BAR                                                      */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        <View style={styles.searchBarContainer}>
          <Search size={17} color="#94A3B8" />
          <TextInput
            style={styles.searchInput}
            placeholder="Search tenant org, company, admin or email..."
            placeholderTextColor="#94A3B8"
            value={searchQuery}
            onChangeText={setSearchQuery}
            clearButtonMode="while-editing"
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity onPress={() => setSearchQuery('')}>
              <X size={16} color="#64748B" />
            </TouchableOpacity>
          )}
        </View>

        {/* Status Filter Tabs */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterTabsScroll}
        >
          <TouchableOpacity
            style={[styles.filterTab, statusFilter === 'all' && styles.filterTabActive]}
            onPress={() => setStatusFilter('all')}
          >
            <Text style={[styles.filterTabText, statusFilter === 'all' && styles.filterTabTextActive]}>
              All ({organizations.length})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.filterTab,
              statusFilter === 'pending' && styles.filterTabActiveAmber,
            ]}
            onPress={() => setStatusFilter('pending')}
          >
            <View style={styles.pendingTabDot} />
            <Text
              style={[
                styles.filterTabText,
                statusFilter === 'pending' && styles.filterTabTextActiveAmber,
              ]}
            >
              Pending Approval ({stats.pending_orgs || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, statusFilter === 'approved' && styles.filterTabActiveGreen]}
            onPress={() => setStatusFilter('approved')}
          >
            <Text
              style={[
                styles.filterTabText,
                statusFilter === 'approved' && styles.filterTabTextActiveGreen,
              ]}
            >
              Approved ({stats.approved_orgs || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, statusFilter === 'suspended' && styles.filterTabActiveSlate]}
            onPress={() => setStatusFilter('suspended')}
          >
            <Text
              style={[
                styles.filterTabText,
                statusFilter === 'suspended' && styles.filterTabTextActiveSlate,
              ]}
            >
              Suspended ({stats.suspended_orgs || 0})
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[styles.filterTab, statusFilter === 'rejected' && styles.filterTabActiveRose]}
            onPress={() => setStatusFilter('rejected')}
          >
            <Text
              style={[
                styles.filterTabText,
                statusFilter === 'rejected' && styles.filterTabTextActiveRose,
              ]}
            >
              Rejected ({stats.rejected_orgs || 0})
            </Text>
          </TouchableOpacity>
        </ScrollView>

        {/* ══════════════════════════════════════════════════════════════════ */}
        {/* 5. ALL CARDS                                                       */}
        {/* ══════════════════════════════════════════════════════════════════ */}
        {loading ? (
          <View style={styles.loadingContainer}>
            <ActivityIndicator size="large" color="#2563EB" />
            <Text style={styles.loadingText}>Loading organizations...</Text>
          </View>
        ) : filteredOrganizations.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Building size={42} color="#CBD5E1" />
            <Text style={styles.emptyTitle}>No Organizations Found</Text>
            <Text style={styles.emptySub}>
              {searchQuery
                ? `No organizations match "${searchQuery}".`
                : `There are currently no organizations with status "${statusFilter}".`}
            </Text>
            <TouchableOpacity
              style={styles.emptyCreateBtn}
              onPress={() => {
                resetCreateForm();
                setIsCreateModalOpen(true);
              }}
            >
              <Plus size={15} color="#FFFFFF" />
              <Text style={styles.emptyCreateBtnText}>+ Create Client Org</Text>
            </TouchableOpacity>
          </View>
        ) : (
          filteredOrganizations.map((org) => {
            const isPending = org.status === 'pending';
            const isApproved = org.status === 'approved';
            const isSuspended = org.status === 'suspended';
            const isRejected = org.status === 'rejected';
            const isActionLoading = actionLoadingId === org.id;

            return (
              <View
                key={org.id}
                style={[
                  styles.orgCard,
                  isPending && styles.orgCardPending,
                  isApproved && styles.orgCardApproved,
                  isSuspended && styles.orgCardSuspended,
                  isRejected && styles.orgCardRejected,
                ]}
              >
                {/* Org Card Top Row */}
                <View style={styles.orgCardHeader}>
                  <View style={styles.orgTitleCol}>
                    <View style={styles.orgNameRow}>
                      <Text style={styles.orgName} numberOfLines={1}>
                        {org.name}
                      </Text>
                      {/* Status Pill */}
                      <View
                        style={[
                          styles.statusPill,
                          isPending && styles.statusPillPending,
                          isApproved && styles.statusPillApproved,
                          isSuspended && styles.statusPillSuspended,
                          isRejected && styles.statusPillRejected,
                        ]}
                      >
                        <View
                          style={[
                            styles.statusPillDot,
                            isPending && styles.statusPillDotPending,
                            isApproved && styles.statusPillDotApproved,
                            isSuspended && styles.statusPillDotSuspended,
                            isRejected && styles.statusPillDotRejected,
                          ]}
                        />
                        <Text
                          style={[
                            styles.statusPillText,
                            isPending && styles.statusPillTextPending,
                            isApproved && styles.statusPillTextApproved,
                            isSuspended && styles.statusPillTextSuspended,
                            isRejected && styles.statusPillTextRejected,
                          ]}
                        >
                          {isPending
                            ? 'Pending Approval'
                            : isApproved
                            ? 'Approved'
                            : isSuspended
                            ? 'Suspended'
                            : 'Rejected'}
                        </Text>
                      </View>
                    </View>

                    {/* Primary Company & Workspace */}
                    <View style={styles.workspaceRow}>
                      <Building size={13} color="#64748B" />
                      <Text style={styles.workspaceText} numberOfLines={1}>
                        {org.primary_company_name || `${org.name} Main`}
                      </Text>
                      {org.companies_count > 1 && (
                        <View style={styles.companyCountBadge}>
                          <Text style={styles.companyCountBadgeText}>
                            +{org.companies_count - 1} more
                          </Text>
                        </View>
                      )}
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.detailsIconBtn}
                    onPress={() => {
                      setSelectedOrg(org);
                      setIsDetailsModalOpen(true);
                    }}
                  >
                    <Eye size={16} color="#2563EB" />
                  </TouchableOpacity>
                </View>

                {/* Administrator Contact Box */}
                <View style={styles.adminContactBox}>
                  <View style={styles.adminAvatar}>
                    <Text style={styles.adminAvatarText}>
                      {(org.admin_name || org.admin_username || 'A').charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={styles.adminTextCol}>
                    <View style={styles.adminNameRow}>
                      <Text style={styles.adminName} numberOfLines={1}>
                        {org.admin_name || 'Admin User'}
                      </Text>
                      <View style={styles.adminRoleTag}>
                        <Text style={styles.adminRoleTagText}>Org Admin</Text>
                      </View>
                    </View>
                    <Text style={styles.adminEmail} numberOfLines={1}>
                      {org.admin_email || 'No email registered'}
                    </Text>
                    {org.admin_phone && (
                      <Text style={styles.adminPhone} numberOfLines={1}>
                        📞 {org.admin_phone}
                      </Text>
                    )}
                  </View>
                </View>

                {/* Card Footer: Date & Decision Actions */}
                <View style={styles.orgCardFooter}>
                  <View style={styles.dateCol}>
                    <Text style={styles.dateLabel}>Registered</Text>
                    <Text style={styles.dateValue}>
                      {new Date(org.created_at).toLocaleDateString([], {
                        month: 'short',
                        day: 'numeric',
                        year: 'numeric',
                      })}
                    </Text>
                  </View>

                  {/* Actions */}
                  <View style={styles.cardActionsRow}>
                    {isActionLoading ? (
                      <ActivityIndicator size="small" color="#2563EB" style={{ padding: 6 }} />
                    ) : isPending ? (
                      <>
                        <TouchableOpacity
                          style={styles.actionBtnApprove}
                          onPress={() => handleStatusUpdate(org.id, 'approved', org.name)}
                          activeOpacity={0.8}
                        >
                          <Check size={14} color="#FFFFFF" />
                          <Text style={styles.actionBtnApproveText}>Approve</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.actionBtnReject}
                          onPress={() => handleStatusUpdate(org.id, 'rejected', org.name)}
                          activeOpacity={0.8}
                        >
                          <X size={14} color="#EF4444" />
                          <Text style={styles.actionBtnRejectText}>Reject</Text>
                        </TouchableOpacity>
                      </>
                    ) : isApproved ? (
                      <>
                        <TouchableOpacity
                          style={styles.actionBtnSuspend}
                          onPress={() => handleStatusUpdate(org.id, 'suspended', org.name)}
                          activeOpacity={0.8}
                        >
                          <AlertTriangle size={13} color="#475569" />
                          <Text style={styles.actionBtnSuspendText}>Suspend</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.actionBtnDetails}
                          onPress={() => {
                            setSelectedOrg(org);
                            setIsDetailsModalOpen(true);
                          }}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.actionBtnDetailsText}>Details</Text>
                        </TouchableOpacity>
                      </>
                    ) : (
                      <>
                        <TouchableOpacity
                          style={styles.actionBtnReactivate}
                          onPress={() => handleStatusUpdate(org.id, 'approved', org.name)}
                          activeOpacity={0.8}
                        >
                          <CheckCircle2 size={13} color="#059669" />
                          <Text style={styles.actionBtnReactivateText}>Re-activate</Text>
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.actionBtnDetails}
                          onPress={() => {
                            setSelectedOrg(org);
                            setIsDetailsModalOpen(true);
                          }}
                          activeOpacity={0.8}
                        >
                          <Text style={styles.actionBtnDetailsText}>Details</Text>
                        </TouchableOpacity>
                      </>
                    )}
                  </View>
                </View>
              </View>
            );
          })
        )}
      </ScrollView>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 6. ORGANIZATION DETAILS MODAL                                      */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <Modal
        visible={isDetailsModalOpen && Boolean(selectedOrg)}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsDetailsModalOpen(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContentSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{selectedOrg?.name}</Text>
                <Text style={styles.modalSubtitle}>Organization Details & Governance</Text>
              </View>
              <TouchableOpacity
                onPress={() => setIsDetailsModalOpen(false)}
                style={styles.modalCloseBtn}
              >
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {selectedOrg && (
              <ScrollView style={styles.modalBodyScroll}>
                {/* Status Banner */}
                <View
                  style={[
                    styles.detailsStatusBanner,
                    selectedOrg.status === 'approved' && styles.bannerApproved,
                    selectedOrg.status === 'pending' && styles.bannerPending,
                    selectedOrg.status === 'suspended' && styles.bannerSuspended,
                    selectedOrg.status === 'rejected' && styles.bannerRejected,
                  ]}
                >
                  <Text style={styles.detailsStatusBannerText}>
                    Status:{' '}
                    <Text style={{ fontWeight: 'bold', textTransform: 'uppercase' }}>
                      {selectedOrg.status}
                    </Text>
                  </Text>
                  <Text style={styles.detailsStatusBannerSub}>
                    {selectedOrg.status === 'approved'
                      ? 'This client organization is fully active and users can log in.'
                      : selectedOrg.status === 'pending'
                      ? 'Awaiting review and authorization by developer.'
                      : 'Account is deactivated. Access is restricted.'}
                  </Text>
                </View>

                {/* Metadata Grid */}
                <View style={styles.detailsInfoCard}>
                  <Text style={styles.detailsSectionHeader}>Organization Metadata</Text>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Organization ID</Text>
                    <Text style={styles.detailsInfoValue}>#{selectedOrg.id}</Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Primary Workspace</Text>
                    <Text style={styles.detailsInfoValue}>
                      {selectedOrg.primary_company_name || 'Main Workspace'}
                    </Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Total Companies</Text>
                    <Text style={styles.detailsInfoValue}>{selectedOrg.companies_count || 1}</Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Registered Users</Text>
                    <Text style={styles.detailsInfoValue}>{selectedOrg.users_count || 1}</Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Creation Date</Text>
                    <Text style={styles.detailsInfoValue}>
                      {new Date(selectedOrg.created_at).toLocaleString()}
                    </Text>
                  </View>
                </View>

                {/* Primary Administrator */}
                <View style={styles.detailsInfoCard}>
                  <Text style={styles.detailsSectionHeader}>Designated Administrator</Text>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Full Name</Text>
                    <Text style={styles.detailsInfoValue}>
                      {selectedOrg.admin_name || 'Not provided'}
                    </Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Email Address</Text>
                    <Text style={styles.detailsInfoValue}>
                      {selectedOrg.admin_email || 'Not provided'}
                    </Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Username</Text>
                    <Text style={styles.detailsInfoValue}>
                      {selectedOrg.admin_username || 'Not provided'}
                    </Text>
                  </View>

                  <View style={styles.detailsInfoRow}>
                    <Text style={styles.detailsInfoLabel}>Phone Number</Text>
                    <Text style={styles.detailsInfoValue}>
                      {selectedOrg.admin_phone || 'None'}
                    </Text>
                  </View>
                </View>

                {/* Quick Governance Actions */}
                <View style={styles.modalActionsBox}>
                  <Text style={styles.modalActionsTitle}>Change Tenant Status</Text>
                  <View style={styles.modalActionButtonsRow}>
                    {selectedOrg.status !== 'approved' && (
                      <TouchableOpacity
                        style={styles.modalActionApproveBtn}
                        onPress={() =>
                          handleStatusUpdate(selectedOrg.id, 'approved', selectedOrg.name)
                        }
                      >
                        <Check size={16} color="#FFFFFF" />
                        <Text style={styles.modalActionApproveBtnText}>Approve & Activate</Text>
                      </TouchableOpacity>
                    )}

                    {selectedOrg.status !== 'suspended' && (
                      <TouchableOpacity
                        style={styles.modalActionSuspendBtn}
                        onPress={() =>
                          handleStatusUpdate(selectedOrg.id, 'suspended', selectedOrg.name)
                        }
                      >
                        <AlertTriangle size={15} color="#475569" />
                        <Text style={styles.modalActionSuspendBtnText}>Suspend</Text>
                      </TouchableOpacity>
                    )}

                    {selectedOrg.status !== 'rejected' && selectedOrg.status === 'pending' && (
                      <TouchableOpacity
                        style={styles.modalActionRejectBtn}
                        onPress={() =>
                          handleStatusUpdate(selectedOrg.id, 'rejected', selectedOrg.name)
                        }
                      >
                        <X size={16} color="#EF4444" />
                        <Text style={styles.modalActionRejectBtnText}>Reject</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>

      {/* ════════════════════════════════════════════════════════════════════ */}
      {/* 7. CREATE CLIENT ORGANIZATION MODAL                                */}
      {/* ════════════════════════════════════════════════════════════════════ */}
      <Modal
        visible={isCreateModalOpen}
        animationType="slide"
        transparent={true}
        onRequestClose={resetCreateForm}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContentSheet}>
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>
                  {createdCredentials ? 'Organization Created!' : 'Create Client Org'}
                </Text>
                <Text style={styles.modalSubtitle}>
                  {createdCredentials
                    ? 'Client credentials are ready for sharing'
                    : 'Provision new tenant organization and admin'}
                </Text>
              </View>
              <TouchableOpacity onPress={resetCreateForm} style={styles.modalCloseBtn}>
                <X size={18} color="#64748B" />
              </TouchableOpacity>
            </View>

            {createdCredentials ? (
              /* Success View with Credentials Card */
              <View style={styles.successContainer}>
                <View style={styles.successIconWrap}>
                  <CheckCircle2 size={44} color="#10B981" />
                </View>
                <Text style={styles.successTitle}>Organization Ready</Text>
                <Text style={styles.successSub}>
                  Client account has been provisioned successfully. Share these credentials with the client administrator.
                </Text>

                <View style={styles.credentialsCard}>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Organization:</Text>
                    <Text style={styles.credentialValue}>{createdCredentials.orgName}</Text>
                  </View>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Administrator:</Text>
                    <Text style={styles.credentialValue}>{createdCredentials.adminName}</Text>
                  </View>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Email:</Text>
                    <Text style={styles.credentialValue}>{createdCredentials.email}</Text>
                  </View>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Username:</Text>
                    <Text style={styles.credentialValue}>{createdCredentials.username}</Text>
                  </View>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Password:</Text>
                    <Text style={[styles.credentialValue, styles.credentialPassword]}>
                      {createdCredentials.password}
                    </Text>
                  </View>
                  <View style={styles.credentialRow}>
                    <Text style={styles.credentialLabel}>Initial Status:</Text>
                    <Text style={[styles.credentialValue, { color: '#059669', fontWeight: 'bold' }]}>
                      {createdCredentials.status.toUpperCase()}
                    </Text>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.copyCredentialsBtn}
                  onPress={handleCopyCredentials}
                  activeOpacity={0.8}
                >
                  <Copy size={16} color="#FFFFFF" />
                  <Text style={styles.copyCredentialsBtnText}>Copy Credentials to Clipboard</Text>
                </TouchableOpacity>

                <TouchableOpacity style={styles.doneBtn} onPress={resetCreateForm}>
                  <Text style={styles.doneBtnText}>Done</Text>
                </TouchableOpacity>
              </View>
            ) : (
              /* Create Form */
              <ScrollView style={styles.modalBodyScroll} showsVerticalScrollIndicator={false}>
                {/* Org Info Section */}
                <Text style={styles.formSectionTitle}>Tenant Organization Details</Text>

                <Text style={styles.inputLabel}>
                  Organization Name <Text style={styles.textRed}>*</Text>
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. Acme Corporation"
                  placeholderTextColor="#94A3B8"
                  value={createOrgName}
                  onChangeText={setCreateOrgName}
                />

                <Text style={styles.inputLabel}>Primary Company / Workspace Name</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Defaults to '[Org Name] Main'"
                  placeholderTextColor="#94A3B8"
                  value={createCompanyName}
                  onChangeText={setCreateCompanyName}
                />

                {/* Admin Info Section */}
                <Text style={[styles.formSectionTitle, { marginTop: 18 }]}>
                  Primary Administrator Account
                </Text>

                <Text style={styles.inputLabel}>
                  Administrator Full Name <Text style={styles.textRed}>*</Text>
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="e.g. John Doe"
                  placeholderTextColor="#94A3B8"
                  value={createAdminName}
                  onChangeText={setCreateAdminName}
                />

                <Text style={styles.inputLabel}>
                  Admin Email Address <Text style={styles.textRed}>*</Text>
                </Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="admin@acme.com"
                  placeholderTextColor="#94A3B8"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={createAdminEmail}
                  onChangeText={setCreateAdminEmail}
                />

                <Text style={styles.inputLabel}>Username (Optional)</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="Defaults to email prefix"
                  placeholderTextColor="#94A3B8"
                  autoCapitalize="none"
                  value={createAdminUsername}
                  onChangeText={setCreateAdminUsername}
                />

                <Text style={styles.inputLabel}>Phone / Mobile Number</Text>
                <TextInput
                  style={styles.modalInput}
                  placeholder="+1 (555) 000-0000"
                  placeholderTextColor="#94A3B8"
                  keyboardType="phone-pad"
                  value={createAdminPhone}
                  onChangeText={setCreateAdminPhone}
                />

                {/* Password Section with Generator */}
                <View style={styles.passwordHeaderRow}>
                  <Text style={styles.inputLabel}>
                    Initial Password <Text style={styles.textRed}>*</Text>
                  </Text>
                  <TouchableOpacity
                    style={styles.generatePasswordBtn}
                    onPress={handleGeneratePassword}
                  >
                    <Sparkles size={12} color="#2563EB" />
                    <Text style={styles.generatePasswordBtnText}>Generate Secure Password</Text>
                  </TouchableOpacity>
                </View>

                <View style={styles.passwordInputContainer}>
                  <TextInput
                    style={styles.passwordInput}
                    placeholder="Enter or generate secure password"
                    placeholderTextColor="#94A3B8"
                    secureTextEntry={!showPassword}
                    value={createPassword}
                    onChangeText={setCreatePassword}
                  />
                  <TouchableOpacity
                    style={styles.showPasswordBtn}
                    onPress={() => setShowPassword(!showPassword)}
                  >
                    <Eye size={16} color={showPassword ? '#2563EB' : '#94A3B8'} />
                  </TouchableOpacity>
                </View>

                {/* Initial Status Selector */}
                <Text style={[styles.inputLabel, { marginTop: 16 }]}>Initial Account Status</Text>
                <View style={styles.statusToggleRow}>
                  <TouchableOpacity
                    style={[
                      styles.statusToggleBtn,
                      createInitialStatus === 'approved' && styles.statusToggleBtnActiveGreen,
                    ]}
                    onPress={() => setCreateInitialStatus('approved')}
                  >
                    <CheckCircle2
                      size={15}
                      color={createInitialStatus === 'approved' ? '#059669' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.statusToggleBtnText,
                        createInitialStatus === 'approved' && styles.statusToggleBtnTextActiveGreen,
                      ]}
                    >
                      Approve Immediately
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={[
                      styles.statusToggleBtn,
                      createInitialStatus === 'pending' && styles.statusToggleBtnActiveAmber,
                    ]}
                    onPress={() => setCreateInitialStatus('pending')}
                  >
                    <Clock
                      size={15}
                      color={createInitialStatus === 'pending' ? '#D97706' : '#64748B'}
                    />
                    <Text
                      style={[
                        styles.statusToggleBtnText,
                        createInitialStatus === 'pending' && styles.statusToggleBtnTextActiveAmber,
                      ]}
                    >
                      Keep Pending
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* Provision Submit Button */}
                <TouchableOpacity
                  style={[styles.submitCreateBtn, isSubmittingCreate && styles.btnDisabled]}
                  onPress={handleCreateOrganization}
                  disabled={isSubmittingCreate}
                  activeOpacity={0.85}
                >
                  {isSubmittingCreate ? (
                    <View style={styles.rowCentered}>
                      <ActivityIndicator size="small" color="#FFFFFF" style={{ marginRight: 8 }} />
                      <Text style={styles.submitCreateBtnText}>Provisioning Tenant...</Text>
                    </View>
                  ) : (
                    <View style={styles.rowCentered}>
                      <Plus size={18} color="#FFFFFF" style={{ marginRight: 6 }} />
                      <Text style={styles.submitCreateBtnText}>Provision Client Organization</Text>
                    </View>
                  )}
                </TouchableOpacity>

                <View style={{ height: 40 }} />
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    backgroundColor: '#F3F6FD',
  },
  stickyHeaderContainer: {
    backgroundColor: '#F3F6FD',
    paddingHorizontal: 16,
    paddingBottom: 8,
    zIndex: 10,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  headerLeft: {
    flex: 1,
    paddingRight: 10,
  },
  greetingSubtitle: {
    fontSize: 13,
    color: '#64748B',
    fontWeight: '500',
    marginBottom: 2,
  },
  greetingTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.4,
  },
  greetingDesc: {
    fontSize: 12,
    color: '#94A3B8',
    marginTop: 4,
    lineHeight: 18,
    fontWeight: '400',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  headerIconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  avatarContainer: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: '#17365D',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.22,
        shadowRadius: 6,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  avatarInitialsText: {
    fontSize: 16,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  headerLogoutBtn: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#FEF2F2',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    ...Platform.select({
      ios: {
        shadowColor: '#EF4444',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.08,
        shadowRadius: 4,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  screenScroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },

  /* 4 KPI Counters Grid */
  kpiGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 18,
  },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  kpiCardActiveAmber: {
    borderColor: '#F59E0B',
    backgroundColor: '#FFFBEB',
  },
  kpiCardActiveGreen: {
    borderColor: '#10B981',
    backgroundColor: '#ECFDF5',
  },
  kpiCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  kpiCardLabel: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  kpiIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kpiCardValue: {
    fontSize: 24,
    fontWeight: '900',
    color: '#0F172A',
    marginTop: 6,
  },
  kpiCardSub: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
    fontWeight: '500',
  },

  /* Organization Section Header */
  organizationSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  organizationTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  organizationSectionTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#0F172A',
    letterSpacing: -0.3,
  },
  organizationCountPill: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  organizationCountPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#2563EB',
  },
  createOrgBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
    gap: 6,
    ...Platform.select({
      ios: {
        shadowColor: '#2563EB',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.28,
        shadowRadius: 5,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  createOrgBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Search Bar */
  searchBarContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    height: 46,
    gap: 10,
    marginBottom: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.03,
        shadowRadius: 4,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  searchInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },

  /* Filter Tabs */
  filterTabsScroll: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  filterTab: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 6,
  },
  filterTabActive: {
    backgroundColor: '#2563EB',
    borderColor: '#2563EB',
  },
  filterTabActiveAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
  },
  filterTabActiveGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  filterTabActiveSlate: {
    backgroundColor: '#F1F5F9',
    borderColor: '#CBD5E1',
  },
  filterTabActiveRose: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  filterTabText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  filterTabTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  filterTabTextActiveAmber: {
    color: '#D97706',
    fontWeight: '700',
  },
  filterTabTextActiveGreen: {
    color: '#059669',
    fontWeight: '700',
  },
  filterTabTextActiveSlate: {
    color: '#475569',
    fontWeight: '700',
  },
  filterTabTextActiveRose: {
    color: '#DC2626',
    fontWeight: '700',
  },
  pendingTabDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D97706',
  },

  /* Loading & Empty */
  loadingContainer: {
    paddingVertical: 50,
    alignItems: 'center',
    gap: 10,
  },
  loadingText: {
    fontSize: 12,
    color: '#64748B',
  },
  emptyContainer: {
    paddingVertical: 50,
    alignItems: 'center',
    gap: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
    marginTop: 6,
  },
  emptySub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    maxWidth: 280,
  },
  emptyCreateBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#2563EB',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 6,
    marginTop: 10,
  },
  emptyCreateBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },

  /* Org Card */
  orgCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 8,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  orgCardPending: {
    borderColor: '#FDE68A',
  },
  orgCardApproved: {
    borderColor: '#E2E8F0',
  },
  orgCardSuspended: {
    borderColor: '#E2E8F0',
  },
  orgCardRejected: {
    borderColor: '#FECACA',
  },
  orgCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  orgTitleCol: {
    flex: 1,
    marginRight: 8,
  },
  orgNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 4,
  },
  orgName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#0F172A',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    gap: 5,
  },
  statusPillPending: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  statusPillApproved: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  statusPillSuspended: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  statusPillRejected: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  statusPillDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  statusPillDotPending: {
    backgroundColor: '#D97706',
  },
  statusPillDotApproved: {
    backgroundColor: '#059669',
  },
  statusPillDotSuspended: {
    backgroundColor: '#64748B',
  },
  statusPillDotRejected: {
    backgroundColor: '#DC2626',
  },
  statusPillText: {
    fontSize: 9,
    fontWeight: '800',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  statusPillTextPending: {
    color: '#D97706',
  },
  statusPillTextApproved: {
    color: '#059669',
  },
  statusPillTextSuspended: {
    color: '#475569',
  },
  statusPillTextRejected: {
    color: '#DC2626',
  },
  workspaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  workspaceText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  companyCountBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  companyCountBadgeText: {
    fontSize: 9,
    color: '#2563EB',
    fontWeight: '700',
  },
  detailsIconBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },

  /* Admin Box */
  adminContactBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  adminAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
  },
  adminAvatarText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  adminTextCol: {
    flex: 1,
  },
  adminNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  adminName: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
  },
  adminRoleTag: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  adminRoleTagText: {
    fontSize: 9,
    fontWeight: '700',
    color: '#2563EB',
  },
  adminEmail: {
    fontSize: 11,
    color: '#64748B',
    marginTop: 2,
  },
  adminPhone: {
    fontSize: 10,
    color: '#64748B',
    marginTop: 2,
  },

  /* Org Card Footer */
  orgCardFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  dateCol: {
    justifyContent: 'center',
  },
  dateLabel: {
    fontSize: 9,
    color: '#94A3B8',
    textTransform: 'uppercase',
    fontWeight: '700',
  },
  dateValue: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
    marginTop: 1,
  },
  cardActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtnApprove: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnApproveText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  actionBtnReject: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnRejectText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#EF4444',
  },
  actionBtnSuspend: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnSuspendText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#475569',
  },
  actionBtnReactivate: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnReactivateText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#059669',
  },
  actionBtnDetails: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnDetailsText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },

  /* Modal Generic */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalContentSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    maxHeight: '90%',
    padding: 20,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.1,
        shadowRadius: 16,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  modalSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBodyScroll: {
    maxHeight: 520,
  },

  /* Details Modal Content */
  detailsStatusBanner: {
    padding: 12,
    borderRadius: 12,
    marginBottom: 14,
  },
  bannerApproved: {
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  bannerPending: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  bannerSuspended: {
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#CBD5E1',
  },
  bannerRejected: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  detailsStatusBannerText: {
    fontSize: 12,
    color: '#0F172A',
    marginBottom: 2,
  },
  detailsStatusBannerSub: {
    fontSize: 11,
    color: '#475569',
  },
  detailsInfoCard: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  detailsSectionHeader: {
    fontSize: 12,
    fontWeight: '800',
    color: '#2563EB',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  detailsInfoRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  detailsInfoLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  detailsInfoValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#0F172A',
    maxWidth: '60%',
    textAlign: 'right',
  },
  modalActionsBox: {
    marginTop: 6,
    paddingTop: 10,
    marginBottom: 20,
  },
  modalActionsTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 10,
  },
  modalActionButtonsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  modalActionApproveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#10B981',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  modalActionApproveBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  modalActionSuspendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  modalActionSuspendBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#475569',
  },
  modalActionRejectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FEE2E2',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    gap: 6,
  },
  modalActionRejectBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#EF4444',
  },

  /* Create Form */
  formSectionTitle: {
    fontSize: 13,
    fontWeight: '800',
    color: '#2563EB',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#334155',
    marginBottom: 6,
  },
  textRed: {
    color: '#EF4444',
  },
  modalInput: {
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    height: 42,
    fontSize: 13,
    color: '#0F172A',
    marginBottom: 12,
  },
  passwordHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  generatePasswordBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  generatePasswordBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  passwordInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingHorizontal: 12,
    height: 42,
    marginBottom: 12,
  },
  passwordInput: {
    flex: 1,
    fontSize: 13,
    color: '#0F172A',
  },
  showPasswordBtn: {
    padding: 6,
  },
  statusToggleRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  statusToggleBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    paddingVertical: 10,
    gap: 6,
  },
  statusToggleBtnActiveGreen: {
    backgroundColor: '#ECFDF5',
    borderColor: '#10B981',
  },
  statusToggleBtnActiveAmber: {
    backgroundColor: '#FFFBEB',
    borderColor: '#F59E0B',
  },
  statusToggleBtnText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#64748B',
  },
  statusToggleBtnTextActiveGreen: {
    color: '#059669',
    fontWeight: '700',
  },
  statusToggleBtnTextActiveAmber: {
    color: '#D97706',
    fontWeight: '700',
  },
  submitCreateBtn: {
    backgroundColor: '#2563EB',
    borderRadius: 12,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    ...Platform.select({
      ios: {
        shadowColor: '#2563EB',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
      },
      android: {
        elevation: 3,
      },
    }),
  },
  submitCreateBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  btnDisabled: {
    opacity: 0.6,
  },
  rowCentered: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Success View */
  successContainer: {
    alignItems: 'center',
    paddingVertical: 10,
  },
  successIconWrap: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#ECFDF5',
    borderWidth: 1,
    borderColor: '#A7F3D0',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  successTitle: {
    fontSize: 18,
    fontWeight: '900',
    color: '#0F172A',
  },
  successSub: {
    fontSize: 12,
    color: '#64748B',
    textAlign: 'center',
    marginTop: 4,
    paddingHorizontal: 20,
    marginBottom: 16,
  },
  credentialsCard: {
    width: '100%',
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: 14,
    marginBottom: 16,
    gap: 8,
  },
  credentialRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  credentialLabel: {
    fontSize: 12,
    color: '#64748B',
  },
  credentialValue: {
    fontSize: 12,
    fontWeight: '700',
    color: '#0F172A',
  },
  credentialPassword: {
    color: '#2563EB',
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  copyCredentialsBtn: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#2563EB',
    height: 44,
    borderRadius: 12,
    gap: 8,
    marginBottom: 10,
    ...Platform.select({
      ios: {
        shadowColor: '#2563EB',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
      },
      android: {
        elevation: 2,
      },
    }),
  },
  copyCredentialsBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  doneBtn: {
    paddingVertical: 8,
    paddingHorizontal: 24,
  },
  doneBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#64748B',
  },
});
