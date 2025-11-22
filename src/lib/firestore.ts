import { 
  collection, 
  query, 
  where, 
  orderBy, 
  limit, 
  getDocs, 
  doc, 
  getDoc, 
  updateDoc, 
  addDoc, 
  deleteDoc,
  writeBatch,
  runTransaction,
  Timestamp,
  FieldValue,
  increment
} from 'firebase/firestore';
import { db } from './firebase';
import { 
  UserData, 
  Organization, 
  GameSession, 
  DashboardStats, 
  UserStats, 
  GroupStats 
} from '@/types/user';

// User-related functions
export async function getUserGames(uid: string): Promise<UserStats> {
  try {
    console.log(`📊 Fetching user stats for: ${uid}`);
    
    // Get user data
    const userDoc = await getDoc(doc(db, 'users', uid));
    const userData = userDoc.data() as UserData;

    if (!userData) {
      console.warn(`⚠️  User ${uid} not found in database`);
      return {
        totalPlaytime: 0,
        gamesPlayed: 0,
        casesCompleted: 0,
        averageScore: 0,
        recentSessions: [],
        gameTypeBreakdown: {}
      };
    }

    console.log(`📈 User data found - gamesPlayed: ${userData.gamesPlayed || 0}, casesCompleted: ${userData.casesCompleted || 0}`);

    // Get user's game sessions - handle case where collection doesn't exist
    let sessions: GameSession[] = [];
    try {
      const sessionsQuery = query(
        collection(db, 'gameSessions'),
        where('userId', '==', uid),
        orderBy('startedAt', 'desc')
      );
      const sessionsSnapshot = await getDocs(sessionsQuery);
      sessions = sessionsSnapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as GameSession[];
      console.log(`🎮 Found ${sessions.length} game sessions for user ${uid}`);
    } catch (sessionError) {
      console.log('ℹ️  No game sessions found or collection does not exist:', sessionError);
      sessions = [];
    }

    // Use user document stats if available (preferred), otherwise calculate from sessions (fallback)
    const gamesPlayed = userData?.gamesPlayed ?? sessions.length;
    let casesCompleted = userData?.casesCompleted ?? sessions.filter(session => session.caseSolved).length;

    // Ensure casesCompleted never exceeds gamesPlayed
    if (casesCompleted > gamesPlayed) {
      console.warn(`⚠️  Cases completed (${casesCompleted}) exceeds games played (${gamesPlayed}). Fixing...`);
      casesCompleted = gamesPlayed;
    }

    // Calculate total playtime: elapsedTime is in seconds, duration is in MINUTES (convert to seconds)
    // const totalPlaytime = userData?.totalPlaytime ?? sessions.reduce((sum, session) => {
    //   const timeInSeconds = (session as any).elapsedTime || (session.duration ? session.duration * 60 : 0);
    //   return sum + timeInSeconds;
    // }, 0);
    // Calculate total playtime: userData stores in MINUTES, convert to seconds
    const totalPlaytime = userData?.totalPlaytime 
    ? userData.totalPlaytime * 60  // Convert minutes to seconds
    : sessions.reduce((sum, session) => {
        const timeInSeconds = (session as any).elapsedTime || (session.duration ? session.duration * 60 : 0);
        return sum + timeInSeconds;
      }, 0);
    const averageScore = userData?.averageScore ?? (sessions.reduce((sum, session) => sum + (session.score || 0), 0) / sessions.length || 0);

    console.log(`📊 Final stats - Games: ${gamesPlayed}, Cases: ${casesCompleted}, Playtime: ${totalPlaytime}s (${Math.floor(totalPlaytime/60)}m), Avg Score: ${averageScore.toFixed(1)}`);

    // Game type breakdown - prefer user document data, fallback to session calculation
    let gameTypeBreakdown: { [key: string]: { sessions: number; playtime: number; averageScore: number } } = {};

    if (userData?.gameTypePerformance) {
      // Use data from user document
      console.log('📋 Using game type performance from user document');
      gameTypeBreakdown = Object.entries(userData.gameTypePerformance).reduce((acc, [gameType, stats]) => {
        acc[gameType] = {
          sessions: stats.played,
          playtime: 0, // We don't store playtime per game type in user doc, so calculate from sessions
          averageScore: stats.averageScore
        };
        return acc;
      }, {} as { [key: string]: { sessions: number; playtime: number; averageScore: number } });

      // Add playtime from sessions for each game type (timeSpent and duration are in MINUTES, convert to seconds)
      sessions.forEach(session => {
        if (gameTypeBreakdown[session.gameType]) {
          // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
          let timeInSeconds = 0;
          if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
            timeInSeconds = Math.floor((session as any).timeSpent * 60);
          } else if ((session as any).elapsedTime) {
            timeInSeconds = (session as any).elapsedTime;
          } else if (session.duration) {
            timeInSeconds = session.duration * 60;
          }
          gameTypeBreakdown[session.gameType].playtime += timeInSeconds;
        }
      });
    } else {
      // Fallback: calculate from sessions
      console.log('📋 Calculating game type performance from sessions');
      sessions.forEach(session => {
        if (!gameTypeBreakdown[session.gameType]) {
          gameTypeBreakdown[session.gameType] = {
            sessions: 0,
            playtime: 0,
            averageScore: 0
          };
        }
        gameTypeBreakdown[session.gameType].sessions++;
        
        // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
        let timeInSeconds = 0;
        if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
          timeInSeconds = Math.floor((session as any).timeSpent * 60);
        } else if ((session as any).elapsedTime) {
          timeInSeconds = (session as any).elapsedTime;
        } else if (session.duration) {
          timeInSeconds = session.duration * 60;
        }
        
        gameTypeBreakdown[session.gameType].playtime += timeInSeconds;
        gameTypeBreakdown[session.gameType].averageScore = 
          (gameTypeBreakdown[session.gameType].averageScore * (gameTypeBreakdown[session.gameType].sessions - 1) + 
           (session.score || 0)) / gameTypeBreakdown[session.gameType].sessions;
      });
    }

    const result = {
      totalPlaytime,
      gamesPlayed,
      casesCompleted,
      averageScore,
      recentSessions: sessions, // All sessions (removed 10 limit)
      gameTypeBreakdown
    };

    console.log(`✅ Successfully fetched stats for ${uid}:`, result);
    return result;
  } catch (error) {
    console.error('❌ Error getting user games:', error);
    throw error;
  }
}

// Group/Organization functions
export async function getGroupUsersWithGames(orgId: string): Promise<GroupStats> {
  try {
    // Get organization data
    const orgDoc = await getDoc(doc(db, 'organizations', orgId));
    const orgData = orgDoc.data() as Organization;

    if (!orgData) {
      throw new Error('Organization not found');
    }

    // Get all users in the organization
    const usersQuery = query(
      collection(db, 'users'),
      where('organizationId', '==', orgId)
    );
    const usersSnapshot = await getDocs(usersQuery);
    const users = usersSnapshot.docs.map(doc => ({
      uid: doc.id,
      ...doc.data()
    })) as UserData[];

    // Get all game sessions for the organization
    const sessionsQuery = query(
      collection(db, 'gameSessions'),
      where('organizationId', '==', orgId),
      orderBy('startedAt', 'desc')
    );
    const sessionsSnapshot = await getDocs(sessionsQuery);
    const sessions = sessionsSnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as GameSession[];

    // Calculate group stats
    // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
    const totalPlaytime = sessions.reduce((sum, session) => {
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      return sum + timeInMinutes;
    }, 0);
    const totalSessions = sessions.length;
    const averageUserPlaytime = users.length > 0 ? totalPlaytime / users.length : 0;

    // Top users by playtime
    const userPlaytimes = new Map<string, number>();
    sessions.forEach(session => {
      const current = userPlaytimes.get(session.userId) || 0;
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      userPlaytimes.set(session.userId, current + timeInMinutes);
    });

    const topUsers = users
      .map(user => ({
        ...user,
        totalPlaytime: userPlaytimes.get(user.uid) || 0
      }))
      .sort((a, b) => b.totalPlaytime - a.totalPlaytime)
      .slice(0, 5);

    // Game type stats
    const gameTypeStats: { [key: string]: { totalSessions: number; totalPlaytime: number; averageScore: number } } = {};
    sessions.forEach(session => {
      if (!gameTypeStats[session.gameType]) {
        gameTypeStats[session.gameType] = {
          totalSessions: 0,
          totalPlaytime: 0,
          averageScore: 0
        };
      }
      gameTypeStats[session.gameType].totalSessions++;
      
      // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      gameTypeStats[session.gameType].totalPlaytime += timeInMinutes;
      
      gameTypeStats[session.gameType].averageScore = 
        (gameTypeStats[session.gameType].averageScore * (gameTypeStats[session.gameType].totalSessions - 1) + 
         (session.score || 0)) / gameTypeStats[session.gameType].totalSessions;
    });

    return {
      organizationId: orgId,
      organizationName: orgData.name,
      totalUsers: users.length,
      totalPlaytime,
      totalSessions,
      averageUserPlaytime,
      topUsers,
      recentActivity: sessions.slice(0, 20), // Last 20 sessions
      gameTypeStats
    };
  } catch (error) {
    console.error('Error getting group users with games:', error);
    throw error;
  }
}

// Admin functions
export async function getAllStats(): Promise<DashboardStats> {
  try {
    // Get all users
    const usersSnapshot = await getDocs(collection(db, 'users'));
    const users = usersSnapshot.docs.map(doc => ({
      uid: doc.id,
      ...doc.data()
    })) as UserData[];

    // Get all organizations
    const orgsSnapshot = await getDocs(collection(db, 'organizations'));
    const organizations = orgsSnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as Organization[];

    // Get all game sessions
    const sessionsSnapshot = await getDocs(collection(db, 'gameSessions'));
    const sessions = sessionsSnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as GameSession[];

    // Calculate global stats
    // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
    const totalPlaytime = sessions.reduce((sum, session) => {
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      return sum + timeInMinutes;
    }, 0);
    const averageSessionDuration = sessions.length > 0 ? totalPlaytime / sessions.length : 0;

    // Top performing users
    const userStats = new Map<string, { playtime: number; score: number; sessions: number }>();
    sessions.forEach(session => {
      const current = userStats.get(session.userId) || { playtime: 0, score: 0, sessions: 0 };
      
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      
      userStats.set(session.userId, {
        playtime: current.playtime + timeInMinutes,
        score: current.score + (session.score || 0),
        sessions: current.sessions + 1
      });
    });

    const topPerformingUsers = users
      .map(user => {
        const stats = userStats.get(user.uid) || { playtime: 0, score: 0, sessions: 0 };
        return {
          ...user,
          totalPlaytime: stats.playtime,
          averageScore: stats.sessions > 0 ? stats.score / stats.sessions : 0
        };
      })
      .sort((a, b) => b.totalPlaytime - a.totalPlaytime)
      .slice(0, 10);

    // Top performing organizations
    const topPerformingOrganizations = organizations
      .sort((a, b) => b.totalPlaytime - a.totalPlaytime)
      .slice(0, 5);

    // Game type stats
    const gameTypeStats: { [key: string]: { totalSessions: number; totalPlaytime: number; averageScore: number } } = {};
    sessions.forEach(session => {
      if (!gameTypeStats[session.gameType]) {
        gameTypeStats[session.gameType] = {
          totalSessions: 0,
          totalPlaytime: 0,
          averageScore: 0
        };
      }
      gameTypeStats[session.gameType].totalSessions++;
      
      // Priority: timeSpent (MINUTES) > elapsedTime (seconds) > duration (MINUTES)
      let timeInMinutes = 0;
      if ((session as any).timeSpent && typeof (session as any).timeSpent === 'number') {
        timeInMinutes = (session as any).timeSpent; // Already in minutes
      } else if ((session as any).elapsedTime) {
        timeInMinutes = Math.floor((session as any).elapsedTime / 60); // Convert seconds to minutes
      } else if (session.duration) {
        timeInMinutes = session.duration; // Already in minutes
      }
      gameTypeStats[session.gameType].totalPlaytime += timeInMinutes;
      
      gameTypeStats[session.gameType].averageScore = 
        (gameTypeStats[session.gameType].averageScore * (gameTypeStats[session.gameType].totalSessions - 1) + 
         (session.score || 0)) / gameTypeStats[session.gameType].totalSessions;
    });

    return {
      totalUsers: users.length,
      totalOrganizations: organizations.length,
      totalSessions: sessions.length,
      totalPlaytime,
      averageSessionDuration,
      topPerformingUsers,
      topPerformingOrganizations,
      gameTypeStats
    };
  } catch (error) {
    console.error('Error getting all stats:', error);
    throw error;
  }
}

// Utility functions for managing organizations
export async function createOrganization(name: string, adminId: string): Promise<string> {
  try {
    const orgData: Omit<Organization, 'id'> = {
      name,
      adminId,
      userIds: [adminId],
      createdAt: new Date().toISOString(),
      totalUsers: 1,
      totalPlaytime: 0,
      totalSessions: 0
    };

    const docRef = await addDoc(collection(db, 'organizations'), orgData);
    
    // Update the admin user's role and organization
    await updateDoc(doc(db, 'users', adminId), {
      role: 'group_admin',
      organizationId: docRef.id,
      organizationName: name
    });

    return docRef.id;
  } catch (error) {
    console.error('Error creating organization:', error);
    throw error;
  }
}

export async function addUserToOrganization(userId: string, orgId: string): Promise<void> {
  try {
    const batch = writeBatch(db);

    // Get organization data
    const orgDoc = await getDoc(doc(db, 'organizations', orgId));
    const orgData = orgDoc.data() as Organization;

    // Update organization
    batch.update(doc(db, 'organizations', orgId), {
      userIds: [...orgData.userIds, userId],
      totalUsers: orgData.totalUsers + 1
    });

    // Update user
    batch.update(doc(db, 'users', userId), {
      organizationId: orgId,
      organizationName: orgData.name
    });

    await batch.commit();
  } catch (error) {
    console.error('Error adding user to organization:', error);
    throw error;
  }
}

// Game session management
export async function createGameSession(sessionData: Omit<GameSession, 'id'>): Promise<string> {
  try {
    // Remove undefined values to prevent Firestore errors
    const cleanedData = Object.entries(sessionData).reduce((acc, [key, value]) => {
      if (value !== undefined) {
        acc[key] = value;
      }
      return acc;
    }, {} as any);
    
    const docRef = await addDoc(collection(db, 'gameSessions'), {
      ...cleanedData,
      startedAt: cleanedData.startedAt || new Date().toISOString()
    });
    return docRef.id;
  } catch (error) {
    console.error('Error creating game session:', error);
    throw error;
  }
}

export async function updateGameSession(sessionId: string, updates: Partial<GameSession>): Promise<void> {
  try {
    // Remove undefined values to prevent Firestore errors
    const cleanedUpdates = Object.entries(updates).reduce((acc, [key, value]) => {
      if (value !== undefined) {
        acc[key] = value;
      }
      return acc;
    }, {} as any);

    await updateDoc(doc(db, 'gameSessions', sessionId), cleanedUpdates);
  } catch (error) {
    console.error('Error updating game session:', error);
    throw error;
  }
}

// Get user's game session history (last N sessions)
export async function getUserGameHistory(userId: string, maxResults: number = 10): Promise<GameSession[]> {
  try {
    const sessionsRef = collection(db, 'gameSessions');

    // Simplified query - doesn't require composite index
    // We filter for completed sessions in code instead of query
    const q = query(
      sessionsRef,
      where('userId', '==', userId),
      orderBy('startedAt', 'desc'),
      limit(maxResults * 2) // Fetch more to account for filtering
    );

    const querySnapshot = await getDocs(q);
    const sessions: GameSession[] = [];

    querySnapshot.forEach((doc) => {
      const data = doc.data();
      // Filter out incomplete sessions (those without endedAt)
      if (data.endedAt) {
        sessions.push({
          id: doc.id,
          ...data
        } as GameSession);
      }
    });

    // Sort by endedAt in descending order and limit results
    return sessions
      .sort((a, b) => {
        const dateA = new Date(a.endedAt || 0).getTime();
        const dateB = new Date(b.endedAt || 0).getTime();
        return dateB - dateA;
      })
      .slice(0, maxResults);
  } catch (error) {
    console.error('Error fetching user game history:', error);
    throw error;
  }
}

// Update user stats when a game session starts - SIMPLE: COUNT GAMES ON START
export async function updateUserStatsOnGameStart(
  userId: string, 
  gameType: string
): Promise<void> {
  try {
    console.log(`🎮 Game started: ${userId}, game=${gameType}`);
    
    const userDocRef = doc(db, 'users', userId);
    
    await runTransaction(db, async (transaction) => {
      const userDoc = await transaction.get(userDocRef);
      
      if (!userDoc.exists()) {
        throw new Error('User document does not exist');
      }
      
      const userData = userDoc.data() as UserData;
      
      // SIMPLE: Just increment games played
      const newGamesPlayed = (userData.gamesPlayed || 0) + 1;
      
      // Update game type played count
      const gameTypePerformance = userData.gameTypePerformance || {};
      const currentGameTypeStats = gameTypePerformance[gameType] || { played: 0, solved: 0, averageScore: 0 };
      const newGameTypePlayed = currentGameTypeStats.played + 1;

      transaction.update(userDocRef, {
        gamesPlayed: newGamesPlayed,
        gameTypePerformance: {
          ...gameTypePerformance,
          [gameType]: {
            played: newGameTypePlayed,
            solved: currentGameTypeStats.solved,
            averageScore: currentGameTypeStats.averageScore
          }
        },
        lastUpdated: new Date().toISOString()
      });
      
      console.log(`✅ Games played: ${newGamesPlayed}, ${gameType} played: ${newGameTypePlayed}`);
    });
    
  } catch (error) {
    console.error('❌ Error updating game start stats:', error);
    throw error;
  }
}

// Update user stats after a game session ends - SIMPLE: COUNT CASES SOLVED ON ANY SCORE
export async function updateUserStatsAfterGame(
  userId: string, 
  gameType: string, 
  caseSolved: boolean, 
  score: number, 
  duration: number
): Promise<void> {
  try {
    console.log(`🎯 Game ended: ${userId}, game=${gameType}, score=${score}`);
    
    const userDocRef = doc(db, 'users', userId);
    
    await runTransaction(db, async (transaction) => {
      const userDoc = await transaction.get(userDocRef);
      
      if (!userDoc.exists()) {
        throw new Error('User document does not exist');
      }
      
      const userData = userDoc.data() as UserData;
      
      // SIMPLE: Count as solved if ANY score (0-100)
      const isSolved = score >= 0;
      let newCasesCompleted = (userData.casesCompleted || 0) + (isSolved ? 1 : 0);
      const newTotalPlaytime = (userData.totalPlaytime || 0) + duration;

      // Calculate new average score
      const currentGamesPlayed = userData.gamesPlayed || 0;

      // Ensure casesCompleted never exceeds gamesPlayed
      if (newCasesCompleted > currentGamesPlayed) {
        console.warn(`⚠️  Cases completed (${newCasesCompleted}) would exceed games played (${currentGamesPlayed}). Capping at ${currentGamesPlayed}`);
        newCasesCompleted = currentGamesPlayed;
      }
      const currentAverageScore = userData.averageScore || 0;
      const totalPreviousScore = currentAverageScore * (currentGamesPlayed - 1);
      const newAverageScore = currentGamesPlayed > 1 
        ? (totalPreviousScore + score) / currentGamesPlayed
        : score;

      // Update game type stats
      const gameTypePerformance = userData.gameTypePerformance || {};
      const currentGameTypeStats = gameTypePerformance[gameType] || { played: 0, solved: 0, averageScore: 0 };
      const newGameTypeSolved = currentGameTypeStats.solved + (isSolved ? 1 : 0);
      const gameTypeTotalScore = currentGameTypeStats.averageScore * currentGameTypeStats.played;
      const newGameTypeAverageScore = currentGameTypeStats.played > 0
        ? (gameTypeTotalScore + score) / currentGameTypeStats.played
        : score;

      transaction.update(userDocRef, {
        casesCompleted: newCasesCompleted,
        totalPlaytime: newTotalPlaytime,
        averageScore: newAverageScore,
        gameTypePerformance: {
          ...gameTypePerformance,
          [gameType]: {
            played: currentGameTypeStats.played, // Keep existing played count
            solved: newGameTypeSolved,
            averageScore: newGameTypeAverageScore
          }
        },
        lastUpdated: new Date().toISOString()
      });
      
      console.log(`✅ Cases solved: ${newCasesCompleted}, playtime: ${newTotalPlaytime}m, avg: ${newAverageScore.toFixed(1)}`);
    });
    
  } catch (error) {
    console.error('❌ Error updating game end stats:', error);
    throw error;
  }
} 