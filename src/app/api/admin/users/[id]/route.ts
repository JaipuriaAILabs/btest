import { NextRequest, NextResponse } from 'next/server';
import { adminAuth, adminDb } from '@/lib/firebase-admin';

// Check if Firebase Admin is properly initialized
function isFirebaseAdminInitialized() {
  return adminAuth && adminDb;
}

// Verify admin token and support both admin and group_admin roles
async function verifyAdminToken(authToken: string, requireSuperAdmin = false) {
  try {
    if (!isFirebaseAdminInitialized()) {
      throw new Error('Firebase Admin SDK not initialized');
    }

    const decodedToken = await adminAuth.verifyIdToken(authToken);
    const userDoc = await adminDb.collection('users').doc(decodedToken.uid).get();
    const userData = userDoc.data();

    if (!userData) {
      return null;
    }

    // Super admin check (only 'admin' role)
    if (requireSuperAdmin) {
      return userData.role === 'admin' ? { ...decodedToken, userData } : null;
    }

    // Allow both 'admin' and 'group_admin' roles
    const isAuthorized = userData.role === 'admin' || userData.role === 'group_admin';
    return isAuthorized ? { ...decodedToken, userData } : null;
  } catch (error) {
    console.error('Token verification failed:', error);
    return null;
  }
}

// GET - Fetch detailed user information
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    if (!isFirebaseAdminInitialized()) {
      return NextResponse.json({
        error: 'Firebase Admin SDK not initialized. Please check server configuration.'
      }, { status: 500 });
    }

    const authToken = request.headers.get('authorization')?.replace('Bearer ', '');

    if (!authToken) {
      return NextResponse.json({ error: 'No auth token provided' }, { status: 401 });
    }

    const adminUser = await verifyAdminToken(authToken);
    if (!adminUser) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 403 });
    }

    const { id: userId } = await params;

    // Get user profile
    const userDoc = await adminDb.collection('users').doc(userId).get();
    if (!userDoc.exists) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const userData = userDoc.data();

    // Group admins can only view users in their organization
    if (adminUser.userData.role === 'group_admin') {
      if (userData?.organizationId !== adminUser.userData.organizationId) {
        return NextResponse.json({
          error: 'Group admins can only view users in their organization'
        }, { status: 403 });
      }
    }

    // Get all game sessions for this user
    console.log(`📊 Fetching game sessions for user: ${userId}`);

    const sessionsSnapshot = await adminDb
      .collection('gameSessions')
      .where('userId', '==', userId)
      .orderBy('startedAt', 'desc')
      .get();

    console.log(`📊 Found ${sessionsSnapshot.size} game sessions`);

    const gameSessions = sessionsSnapshot.docs.map((doc: any) => {
      const data = doc.data();
      console.log(`  Session ${doc.id}: elapsedTime=${data.elapsedTime}, duration=${data.duration}, overallScore=${data.overallScore}`);
      return {
        id: doc.id,
        ...data,
      };
    });

    // Calculate comprehensive statistics
    const completedSessions = gameSessions.filter((s: any) => s.caseSolved);
    const totalGames = gameSessions.length;
    const casesCompleted = completedSessions.length;

    // Calculate total playtime (in seconds)
    // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
    const totalPlaytime = gameSessions.reduce((total: number, session: any) => {
      let timeInSeconds = 0;
      if (session.timeSpent && typeof session.timeSpent === 'number') {
        timeInSeconds = Math.floor(session.timeSpent * 60); // Convert minutes to seconds
      } else if (session.elapsedTime) {
        timeInSeconds = session.elapsedTime; // Already in seconds
      } else if (session.duration) {
        timeInSeconds = session.duration * 60; // Convert minutes to seconds
      }
      return total + timeInSeconds;
    }, 0);

    console.log(`📊 Total playtime calculated: ${totalPlaytime} seconds (${Math.floor(totalPlaytime/60)} minutes)`);

    // Calculate average score - check both overallScore and score fields
    const sessionsWithScores = gameSessions.filter((s: any) => {
      const scoreValue = s.overallScore ?? s.score;
      return scoreValue !== undefined && scoreValue !== null && scoreValue > 0;
    });
    const averageScore = sessionsWithScores.length > 0
      ? sessionsWithScores.reduce((sum: number, s: any) => sum + (s.overallScore ?? s.score ?? 0), 0) / sessionsWithScores.length
      : 0;

    console.log(`📊 Average score calculated: ${averageScore.toFixed(2)}% from ${sessionsWithScores.length} sessions with scores`);

    // Get recent activity (last 20 sessions)
    const recentActivity = gameSessions.slice(0, 20).map((session: any) => {
      // Determine scenario for Critical Thinking Simulation
      let scenarioLabel = '';
      if (session.gameType === 'food-safety' && session.caseTitle) {
        if (session.caseTitle.includes('Stranded Asset') || session.caseTitle.includes('Korba')) {
          scenarioLabel = ' (Stranded Asset)';
        } else if (session.caseTitle.includes('Reliability Paradox') || session.caseTitle.includes('Vindyachal')) {
          scenarioLabel = ' (Reliability Paradox)';
        } else if (session.caseTitle.includes('Compliance Crucible') || session.caseTitle.includes('Farakka') || session.caseTitle.includes('CERC')) {
          scenarioLabel = ' (Compliance Crucible)';
        } else if (session.caseTitle.includes('Maggi')) {
          scenarioLabel = ' (Maggi Crisis)';
        }
      }
      
      return {
        id: session.id,
        action: session.caseSolved ? 'game_completed' : 'game_attempted',
        timestamp: session.startedAt,
        gameType: session.gameType,
        scenario: scenarioLabel,
        score: session.overallScore ?? session.score,
        metadata: {
          gameTitle: session.caseTitle,
          status: session.caseSolved ? 'Solved' : 'Incomplete',
          hintsUsed: session.hintsUsed || session.hints || 0,
        },
      };
    });

    // Calculate statistics by game type and scenario
    const gameTypeStats: any = {};
    const scenarioStats: any = {
      maggiCrisis: { total: 0, completed: 0, totalScore: 0, avgScore: 0, sessionsWithScores: 0 },
      strandedAsset: { total: 0, completed: 0, totalScore: 0, avgScore: 0, sessionsWithScores: 0 },
      reliabilityParadox: { total: 0, completed: 0, totalScore: 0, avgScore: 0, sessionsWithScores: 0 },
      complianceCrucible: { total: 0, completed: 0, totalScore: 0, avgScore: 0, sessionsWithScores: 0 }
    };
    
    gameSessions.forEach((session: any) => {
      const type = session.gameType || 'unknown';
      if (!gameTypeStats[type]) {
        gameTypeStats[type] = {
          total: 0,
          completed: 0,
          totalScore: 0,
          avgScore: 0,
        };
      }
      gameTypeStats[type].total += 1;
      if (session.caseSolved) {
        gameTypeStats[type].completed += 1;
      }
      // Check both overallScore and score fields
      const scoreValue = session.overallScore ?? session.score;
      if (scoreValue !== undefined && scoreValue !== null && scoreValue > 0) {
        gameTypeStats[type].totalScore += scoreValue;
        gameTypeStats[type].sessionsWithScores = (gameTypeStats[type].sessionsWithScores || 0) + 1;
      }
      
      // Track Critical Thinking Simulation scenarios separately
      if (type === 'food-safety' && session.caseTitle) {
        let scenarioKey = '';
        if (session.caseTitle.includes('Stranded Asset') || session.caseTitle.includes('Korba')) {
          scenarioKey = 'strandedAsset';
        } else if (session.caseTitle.includes('Reliability Paradox') || session.caseTitle.includes('Vindyachal')) {
          scenarioKey = 'reliabilityParadox';
        } else if (session.caseTitle.includes('Compliance Crucible') || session.caseTitle.includes('Farakka') || session.caseTitle.includes('CERC')) {
          scenarioKey = 'complianceCrucible';
        } else if (session.caseTitle.includes('Maggi')) {
          scenarioKey = 'maggiCrisis';
        }
        
        if (scenarioKey) {
          scenarioStats[scenarioKey].total += 1;
          if (session.caseSolved) {
            scenarioStats[scenarioKey].completed += 1;
          }
          if (scoreValue !== undefined && scoreValue !== null && scoreValue > 0) {
            scenarioStats[scenarioKey].totalScore += scoreValue;
            scenarioStats[scenarioKey].sessionsWithScores += 1;
          }
        }
      }
    });

    // Calculate average scores for each game type
    Object.keys(gameTypeStats).forEach((type) => {
      const stats = gameTypeStats[type];
      // Only calculate average from sessions that have scores
      stats.avgScore = (stats.sessionsWithScores && stats.sessionsWithScores > 0)
        ? stats.totalScore / stats.sessionsWithScores
        : 0;
      delete stats.sessionsWithScores; // Remove helper field from final output
    });
    
    // Calculate average scores for each Critical Thinking scenario
    Object.keys(scenarioStats).forEach((scenario) => {
      const stats = scenarioStats[scenario];
      stats.avgScore = (stats.sessionsWithScores > 0)
        ? stats.totalScore / stats.sessionsWithScores
        : 0;
      delete stats.sessionsWithScores; // Remove helper field from final output
    });

    // Response object
    const response = {
      profile: {
        uid: userId,
        email: userData?.email,
        displayName: userData?.displayName,
        role: userData?.role,
        organizationId: userData?.organizationId,
        organizationName: userData?.organizationName,
        createdAt: userData?.createdAt,
        lastLoginAt: userData?.lastLoginAt,
      },
      stats: {
        gamesPlayed: totalGames,
        casesCompleted: casesCompleted,
        totalPlaytime: totalPlaytime, // in seconds
        averageScore: Math.round(averageScore * 100) / 100,
        completionRate: totalGames > 0 ? Math.round((casesCompleted / totalGames) * 100) : 0,
        gameTypeStats,
        criticalThinkingScenarios: scenarioStats, // Separate stats for Maggi Crisis and Penalty Paradox
      },
      gameHistory: gameSessions,
      recentActivity,
    };

    return NextResponse.json(response, {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        'Pragma': 'no-cache',
        'Expires': '0',
      }
    });
  } catch (error: any) {
    console.error('Error fetching user details:', error);
    return NextResponse.json({
      error: 'Internal server error',
      details: error.message
    }, { status: 500 });
  }
}
