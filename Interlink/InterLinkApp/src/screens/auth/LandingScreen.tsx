import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  StatusBar,
  FlatList,
  Animated,
  Platform,
  Image,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  ArrowRight,
  ArrowLeft,
  CheckSquare,
  Clock,
  Calendar,
  FolderKanban,
  MessageSquare,
  Sparkles,
  Users,
  CheckCircle2,
  Video,
  Receipt,
  BookOpen,
  Zap,
} from 'lucide-react-native';
import { AuthStackParamList } from '../../navigation/types';
import { theme } from '../../constants/theme';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

type LandingScreenNavigationProp = NativeStackNavigationProp<
  AuthStackParamList,
  'Landing'
>;

interface LandingScreenProps {
  navigation: LandingScreenNavigationProp;
}

export const LandingScreen: React.FC<LandingScreenProps> = ({ navigation }) => {
  const insets = useSafeAreaInsets();
  const [currentIndex, setCurrentIndex] = useState(0);
  const flatListRef = useRef<FlatList>(null);
  const scrollX = useRef(new Animated.Value(0)).current;

  const goToSlide = (index: number) => {
    if (index >= 0 && index <= 1) {
      flatListRef.current?.scrollToIndex({
        index,
        animated: true,
      });
      setCurrentIndex(index);
    }
  };

  const handleNext = () => {
    if (currentIndex < 1) {
      goToSlide(currentIndex + 1);
    } else {
      navigation.navigate('Login');
    }
  };

  const handleSkip = () => {
    navigation.navigate('Login');
  };

  const onScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { x: scrollX } } }],
    { useNativeDriver: false }
  );

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: any) => {
      if (
        viewableItems &&
        viewableItems.length > 0 &&
        typeof viewableItems[0].index === 'number'
      ) {
        setCurrentIndex(viewableItems[0].index);
      }
    }
  ).current;

  const viewabilityConfig = useRef({
    viewAreaCoveragePercentThreshold: 50,
  }).current;

  const getItemLayout = (_: any, index: number) => ({
    length: SCREEN_WIDTH,
    offset: SCREEN_WIDTH * index,
    index,
  });

  /**
   * Reusable Consistent Header for Both Slides with Back button on Slide 2
   */
  const renderHeader = (slideIndex = 0) => (
    <View style={[styles.slideTopHeader, { paddingTop: insets.top + 8 }]}>
      <View style={styles.brandRowSimple}>
        {slideIndex > 0 && (
          <TouchableOpacity
            style={styles.backBtnHeader}
            onPress={() => goToSlide(slideIndex - 1)}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            activeOpacity={0.75}
            accessibilityLabel="Previous slide"
          >
            <ArrowLeft size={16} color="#17365D" strokeWidth={2.3} />
          </TouchableOpacity>
        )}

        <View style={styles.headerLogoWrap}>
          <Image
            source={require('../../Images/logo.png')}
            style={styles.headerLogoImage}
            resizeMode="contain"
          />
        </View>
      </View>

      <TouchableOpacity
        onPress={handleSkip}
        hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
        activeOpacity={0.7}
      >
        <Text style={styles.headerSkipText}>Skip</Text>
      </TouchableOpacity>
    </View>
  );

  /**
   * Reusable Consistent Bottom Bar with 2 Clickable Progress Indicators & Action Button
   */
  const renderBottomBar = (slideIndex: number, isLast = false) => (
    <View
      style={[
        styles.slideBottomBar,
        { paddingBottom: Math.max(insets.bottom, 22) },
      ]}
    >
      {/* 2 Clickable Pagination Dots */}
      <View style={styles.paginationDotsWrap}>
        {[0, 1].map((idx) => {
          const isActive = slideIndex === idx;
          return (
            <TouchableOpacity
              key={idx}
              onPress={() => goToSlide(idx)}
              hitSlop={{ top: 14, bottom: 14, left: 10, right: 10 }}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Go to slide ${idx + 1}`}
            >
              <View
                style={[
                  styles.dotPill,
                  isActive ? styles.dotPillActive : styles.dotInactive,
                ]}
              />
            </TouchableOpacity>
          );
        })}
      </View>

      {/* Action Arrow Button (Next or Get Started) */}
      <TouchableOpacity
        style={styles.actionArrowBtn}
        onPress={handleNext}
        activeOpacity={0.85}
      >
        <Text style={styles.actionArrowBtnText}>
          {isLast ? 'Get Started' : 'Next'}
        </Text>
        <ArrowRight size={17} color="#FFFFFF" strokeWidth={2.5} />
      </TouchableOpacity>
    </View>
  );

  // -------------------------------------------------------------
  // SLIDE 1: "Unified Workspace & Modern Operations"
  // -------------------------------------------------------------
  const renderSlide1 = () => (
    <View style={[styles.slideContainer, { width: SCREEN_WIDTH }]}>
      {renderHeader(0)}

      <View style={styles.slide1Body}>
        {/* Title & Tagline */}
        <View style={styles.slide1HeadingWrap}>
          <Text style={styles.slide1Heading}>
            {'Unified Workspace &\nModern Operations'}
          </Text>
          <Text style={styles.slide1SubHeading}>
            Manage projects, tasks, live attendance, HD video meetings, whiteboards, and team chats in one connected app.
          </Text>
        </View>

        {/* Hero Visual Card */}
        <View style={styles.heroVisualCard}>
          {/* Top Floating Badge Row */}
    

          {/* Metric 1: Active Projects */}
          <View style={styles.heroMetricRow}>
            <View style={[styles.heroMetricIconWrap, { backgroundColor: '#EFF6FF' }]}>
              <FolderKanban size={18} color="#2563EB" strokeWidth={2.2} />
            </View>
            <View style={styles.heroMetricTexts}>
              <Text style={styles.heroMetricTitle}>Projects & Deliverables</Text>
              <Text style={styles.heroMetricSub}>Kanban, Gantt & SLA Milestones</Text>
            </View>
            <View style={[styles.heroMetricBadge, { backgroundColor: '#EFF6FF' }]}>
              <Text style={[styles.heroMetricBadgeText, { color: '#2563EB' }]}>REAL-TIME</Text>
            </View>
          </View>

          {/* Metric 2: Today's Shift & Attendance */}
          <View style={styles.heroMetricRow}>
            <View style={[styles.heroMetricIconWrap, { backgroundColor: '#ECFDF5' }]}>
              <Clock size={18} color="#059669" strokeWidth={2.2} />
            </View>
            <View style={styles.heroMetricTexts}>
              <Text style={styles.heroMetricTitle}>Attendance & Timesheets</Text>
              <Text style={styles.heroMetricSub}>Shift Check-Ins & Weekly Logs</Text>
            </View>
            <View style={[styles.heroMetricBadge, { backgroundColor: '#ECFDF5' }]}>
              <Text style={[styles.heroMetricBadgeText, { color: '#059669' }]}>ON DUTY</Text>
            </View>
          </View>

          {/* Metric 3: Meetings & Whiteboard */}
          <View style={styles.heroMetricRow}>
            <View style={[styles.heroMetricIconWrap, { backgroundColor: '#FFFBEB' }]}>
              <Video size={18} color="#D97706" strokeWidth={2.2} />
            </View>
            <View style={styles.heroMetricTexts}>
              <Text style={styles.heroMetricTitle}>Video Meetings & Whiteboard</Text>
              <Text style={styles.heroMetricSub}>Live Calls, Notes & Canvas Sync</Text>
            </View>
            <View style={[styles.heroMetricBadge, { backgroundColor: '#FFFBEB' }]}>
              <Text style={[styles.heroMetricBadgeText, { color: '#D97706' }]}>HD SYNC</Text>
            </View>
          </View>

          {/* Metric 4: Team Collaboration Pulse */}
          <View style={styles.heroMetricRow}>
            <View style={[styles.heroMetricIconWrap, { backgroundColor: '#EEF2FF' }]}>
              <Users size={18} color="#4F46E5" strokeWidth={2.2} />
            </View>
            <View style={styles.heroMetricTexts}>
              <Text style={styles.heroMetricTitle}>Team Collaboration</Text>
              <Text style={styles.heroMetricSub}>Channels, Mentions & Approvals</Text>
            </View>
            <View style={[styles.heroMetricBadge, { backgroundColor: '#EEF2FF' }]}>
              <CheckCircle2 size={14} color="#4F46E5" strokeWidth={2.4} />
            </View>
          </View>
        </View>
      </View>

      {renderBottomBar(0, false)}
    </View>
  );

  // -------------------------------------------------------------
  // SLIDE 2: Features List (One Card Per Line with Alternating Offset)
  // Matching MyVms Slide 2 Signature UI Design
  // -------------------------------------------------------------
  const renderSlide2 = () => {
    const featureChips = [
      {
        id: 'tasks',
        title: 'Tasks, Kanban & Gantt',
        subtitle: 'Track sprints, blockers & priorities',
        icon: CheckSquare,
        bg: '#EFF6FF',
        border: '#BFDBFE',
        color: '#2563EB',
      },
      {
        id: 'timesheets',
        title: 'Attendance & Timesheets',
        subtitle: 'Shift punch-ins, logs & weekly reviews',
        icon: Clock,
        bg: '#FEF3C7',
        border: '#FDE68A',
        color: '#D97706',
      },
      {
        id: 'calendar',
        title: 'Meetings & Calendar',
        subtitle: 'HD video calls, schedules & whiteboard',
        icon: Calendar,
        bg: '#ECFDF5',
        border: '#A7F3D0',
        color: '#059669',
      },
      {
        id: 'expenses',
        title: 'Expenses & Approvals',
        subtitle: 'Receipts, allowances & workflow rules',
        icon: Receipt,
        bg: '#EEF2FF',
        border: '#C7D2FE',
        color: '#4F46E5',
      },
      {
        id: 'chat',
        title: 'Team Chat & Polls',
        subtitle: 'Direct channels, announcements & files',
        icon: MessageSquare,
        bg: '#F5F3FF',
        border: '#DDD6FE',
        color: '#7C3AED',
      },
      {
        id: 'knowledge',
        title: 'Knowledge Base & Docs',
        subtitle: 'SOPs, notes, tickets & company docs',
        icon: BookOpen,
        bg: '#ECFEFF',
        border: '#A5F3FC',
        color: '#0891B2',
      },
    ];

    return (
      <View style={[styles.slideContainer, { width: SCREEN_WIDTH }]}>
        {renderHeader(1)}

        <View style={styles.slide2Body}>
          {/* Feature Cards: One Card Per Line, Alternating Offset */}
          <View style={styles.cardsOnePerLineList}>
            {featureChips.map((chip, index) => {
              const IconComp = chip.icon;
              const isOffset = index % 2 === 1;
              return (
                <View
                  key={chip.id}
                  style={[
                    styles.featureChipCardFull,
                    {
                      backgroundColor: chip.bg,
                      borderColor: chip.border,
                      marginLeft: isOffset ? 32 : 0,
                      marginRight: isOffset ? 0 : 32,
                    },
                  ]}
                >
                  <View style={styles.chipIconBubble}>
                    <IconComp size={19} color={chip.color} strokeWidth={2.4} />
                  </View>
                  <View style={styles.chipTextCol}>
                    <Text
                      style={[styles.chipCardTitleFull, { color: chip.color }]}
                      numberOfLines={1}
                    >
                      {chip.title}
                    </Text>
                    <Text style={styles.chipCardSubFull} numberOfLines={1}>
                      {chip.subtitle}
                    </Text>
                  </View>
                </View>
              );
            })}
          </View>

          {/* Description & Heading */}
          <View style={styles.slide2TextContent}>
            <Text style={styles.slide2Heading}>
              Every Department Connected in One App.
            </Text>
            <Text style={styles.slide2Description}>
              Consolidate projects, attendance, approvals, expenses, knowledge articles, and team discussions into one seamless mobile workspace.
            </Text>
          </View>
        </View>

        {renderBottomBar(1, true)}
      </View>
    );
  };

  const slides = [
    { key: 'slide1', render: renderSlide1 },
    { key: 'slide2', render: renderSlide2 },
  ];

  return (
    <View style={styles.mainContainer}>
      <StatusBar barStyle="dark-content" />

      <FlatList
        ref={flatListRef}
        data={slides}
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => item.render()}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        bounces={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={viewabilityConfig}
        getItemLayout={getItemLayout}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  mainContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  slideContainer: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },

  // -------------------------------------------------------------
  // CONSISTENT TOP HEADER (IDENTICAL ON ALL 3 SCREENS)
  // -------------------------------------------------------------
  slideTopHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 8,
    minHeight: 48,
  },
  brandRowSimple: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerLogoWrap: {
    width: 144,
    height: 36,
    overflow: 'hidden',
    justifyContent: 'center',
    alignItems: 'flex-start',
  },
  headerLogoImage: {
    width: 144,
    height: 144,
    marginTop: 2,
  },
  backBtnHeader: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
    borderWidth: 1,
    borderColor: '#DBEAFE',
  },
  headerSkipText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#64748B',
    paddingHorizontal: 4,
    paddingVertical: 2,
  },

  // -------------------------------------------------------------
  // SLIDE 1 STYLES
  // -------------------------------------------------------------
  slide1Body: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 8,
    paddingBottom: 16,
  },
  slide1HeadingWrap: {
    gap: 8,
    paddingTop: 6,
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  eyebrowPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#2563EB',
    letterSpacing: 0.7,
  },
  slide1Heading: {
    fontSize: 27,
    fontWeight: '900',
    color: '#17365D',
    lineHeight: 34,
    letterSpacing: -0.5,
  },
  slide1SubHeading: {
    fontSize: 13.5,
    color: '#5B6573',
    lineHeight: 20,
    fontWeight: '500',
  },
  heroVisualCard: {
    backgroundColor: '#485da4ff',
    borderRadius: 24,
    padding: 16,
    gap: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.08,
        shadowRadius: 16,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  heroCardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  heroFloatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  heroFloatingBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#2563EB',
    letterSpacing: 0.7,
  },
  heroOnlinePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECFDF5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#A7F3D0',
  },
  heroOnlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10B981',
  },
  heroOnlineText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#059669',
  },
  heroMetricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  heroMetricIconWrap: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroMetricTexts: {
    flex: 1,
  },
  heroMetricTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 2,
  },
  heroMetricSub: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  heroMetricBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  heroMetricBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#2563EB',
  },

  // -------------------------------------------------------------
  // SLIDE 2 STYLES (MATCHING MYVMS ALTERNATING OFFSET CARDS)
  // -------------------------------------------------------------
  slide2Body: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: 10,
    paddingBottom: 10,
  },
  cardsOnePerLineList: {
    gap: 10,
    width: '100%',
  },
  featureChipCardFull: {
    width: SCREEN_WIDTH - 48 - 32,
    height: 56,
    borderRadius: 16,
    borderWidth: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 12,
    ...Platform.select({
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 3,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  chipTextCol: {
    flex: 1,
  },
  chipIconBubble: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 2,
      },
      android: {
        elevation: 1,
      },
    }),
  },
  chipCardTitleFull: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  chipCardSubFull: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '500',
    marginTop: 1,
  },
  slide2TextContent: {
    gap: 6,
    paddingTop: 6,
  },
  slide2Heading: {
    fontSize: 24,
    fontWeight: '900',
    color: '#17365D',
    lineHeight: 30,
    letterSpacing: -0.5,
  },
  slide2Description: {
    fontSize: 13,
    color: '#5B6573',
    lineHeight: 19,
    fontWeight: '500',
  },

  // -------------------------------------------------------------
  // CONSISTENT BOTTOM BAR & ACTION BUTTON (IDENTICAL ON BOTH SCREENS)
  // -------------------------------------------------------------
  slideBottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
    minHeight: 56,
  },
  paginationDotsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dotPill: {
    height: 8,
    borderRadius: 4,
  },
  dotInactive: {
    width: 8,
    backgroundColor: '#CBD5E1',
  },
  dotPillActive: {
    width: 24,
    backgroundColor: '#17365D',
  },
  actionArrowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#17365D',
    paddingHorizontal: 22,
    paddingVertical: 12,
    borderRadius: 24,
    ...Platform.select({
      ios: {
        shadowColor: '#17365D',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.28,
        shadowRadius: 8,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  actionArrowBtnText: {
    fontSize: 14.5,
    fontWeight: '800',
    color: '#FFFFFF',
    letterSpacing: 0.3,
  },
});
