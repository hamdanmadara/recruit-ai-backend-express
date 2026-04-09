import { query, queryOne } from '../config/database';
import { hashPassword, comparePassword } from '../utils/password';
import { generateTokens } from '../utils/jwt';
import { User, Profile, UserWithProfile, AuthTokens } from '../types';

interface SignupInput {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  companyName?: string;
}

interface LoginInput {
  email: string;
  password: string;
}

interface AuthResult {
  user: UserWithProfile;
  tokens: AuthTokens;
}

export async function signup(input: SignupInput): Promise<AuthResult> {
  const existing = await queryOne<User>(
    'SELECT id FROM users WHERE email = $1',
    [input.email.toLowerCase()]
  );

  if (existing) {
    throw Object.assign(new Error('Email already registered'), { statusCode: 409 });
  }

  const passwordHash = await hashPassword(input.password);

  const user = await queryOne<User>(
    `INSERT INTO users (email, first_name, last_name, password_hash)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [input.email.toLowerCase(), input.firstName, input.lastName, passwordHash]
  );

  if (!user) throw new Error('Failed to create user');

  const profile = await queryOne<Profile>(
    `INSERT INTO profiles (user_id, role, company_name)
     VALUES ($1, 'recruiter', $2)
     RETURNING *`,
    [user.id, input.companyName || '']
  );

  if (!profile) throw new Error('Failed to create profile');

  const tokens = generateTokens({
    userId: user.id,
    email: user.email,
    role: profile.role,
  });

  return {
    user: formatUserWithProfile(user, profile),
    tokens,
  };
}

export async function login(input: LoginInput): Promise<AuthResult> {
  const user = await queryOne<User>(
    'SELECT * FROM users WHERE email = $1 AND is_active = true',
    [input.email.toLowerCase()]
  );

  if (!user) {
    throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
  }

  const valid = await comparePassword(input.password, user.password_hash);
  if (!valid) {
    throw Object.assign(new Error('Invalid email or password'), { statusCode: 401 });
  }

  const profile = await queryOne<Profile>(
    'SELECT * FROM profiles WHERE user_id = $1',
    [user.id]
  );

  if (!profile) throw new Error('Profile not found');

  const tokens = generateTokens({
    userId: user.id,
    email: user.email,
    role: profile.role,
  });

  return {
    user: formatUserWithProfile(user, profile),
    tokens,
  };
}

export async function getMe(userId: string): Promise<UserWithProfile> {
  const user = await queryOne<User>(
    'SELECT * FROM users WHERE id = $1 AND is_active = true',
    [userId]
  );

  if (!user) {
    throw Object.assign(new Error('User not found'), { statusCode: 404 });
  }

  const profile = await queryOne<Profile>(
    'SELECT * FROM profiles WHERE user_id = $1',
    [user.id]
  );

  if (!profile) throw new Error('Profile not found');

  return formatUserWithProfile(user, profile);
}

export async function refreshTokens(userId: string): Promise<AuthTokens> {
  const user = await queryOne<User>(
    'SELECT * FROM users WHERE id = $1 AND is_active = true',
    [userId]
  );

  if (!user) {
    throw Object.assign(new Error('User not found'), { statusCode: 401 });
  }

  const profile = await queryOne<Profile>(
    'SELECT * FROM profiles WHERE user_id = $1',
    [user.id]
  );

  if (!profile) throw new Error('Profile not found');

  return generateTokens({
    userId: user.id,
    email: user.email,
    role: profile.role,
  });
}

function formatUserWithProfile(user: User, profile: Profile): UserWithProfile {
  const { password_hash, ...userData } = user;
  const { user_id, ...profileData } = profile;
  return { ...userData, profile: profileData };
}
