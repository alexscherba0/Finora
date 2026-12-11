package com.scherba.backend.auth;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.UUID;

@Service
class AuthService {
    static final String ISSUER = "finora";
    private static final Duration ACCESS_LIFETIME = Duration.ofMinutes(10);
    private static final SecureRandom RANDOM = new SecureRandom();

    private final JdbcClient jdbc;
    private final PasswordEncoder passwords;
    private final JwtEncoder jwtEncoder;
    private final String missingUserHash;

    AuthService(JdbcClient jdbc, PasswordEncoder passwords, JwtEncoder jwtEncoder) {
        this.jdbc = jdbc;
        this.passwords = passwords;
        this.jwtEncoder = jwtEncoder;
        this.missingUserHash = passwords.encode(newRefreshToken());
    }

    void bootstrap(String username, String password) {
        if (username.isEmpty() && password.isEmpty()) {
            return;
        }
        if (!username.matches("[a-zA-Z0-9_.-]{1,64}") || !validNewPassword(password)) {
            throw new IllegalArgumentException("FINORA_BOOTSTRAP_USERNAME or FINORA_BOOTSTRAP_PASSWORD is invalid");
        }
        jdbc.sql("INSERT INTO app_user (id, username, password_hash) VALUES (?, ?, ?) ON CONFLICT (username) DO NOTHING")
                .params(UUID.randomUUID(), username, passwords.encode(password)).update();
    }

    @Transactional
    SessionTokens login(String username, String password) {
        var user = jdbc.sql("SELECT id, username, password_hash FROM app_user WHERE username = ? FOR UPDATE")
                .param(username).query(User.class).optional().orElse(null);
        String hash = user == null ? missingUserHash : user.passwordHash();
        if (!matches(password, hash) || user == null) {
            throw unauthorized("Неверный логин или пароль.");
        }

        var sessionId = UUID.randomUUID();
        var refreshToken = newRefreshToken();
        jdbc.sql("DELETE FROM refresh_session WHERE user_id = ? AND expires_at <= CURRENT_TIMESTAMP")
                .param(user.id()).update();
        jdbc.sql("""
                INSERT INTO refresh_session (id, user_id, refresh_hash, expires_at)
                VALUES (?, ?, ?, CURRENT_TIMESTAMP + INTERVAL '14 days')
                """)
                .params(sessionId, user.id(), digest(refreshToken)).update();
        return issueTokens(sessionId, user.id(), user.username(), refreshToken);
    }

    @Transactional
    SessionTokens refresh(String oldToken) {
        var refreshToken = newRefreshToken();
        var session = jdbc.sql("""
                WITH rotated AS (
                    UPDATE refresh_session SET refresh_hash = ?, updated_at = CURRENT_TIMESTAMP
                    WHERE refresh_hash = ? AND expires_at > CURRENT_TIMESTAMP
                    RETURNING id, user_id
                )
                SELECT rotated.id, rotated.user_id, app_user.username
                FROM rotated JOIN app_user ON app_user.id = rotated.user_id
                """)
                .params(digest(refreshToken), digest(oldToken)).query(ActiveSession.class).optional()
                .orElseThrow(() -> unauthorized("Сессия истекла. Войдите снова."));
        return issueTokens(session.id(), session.userId(), session.username(), refreshToken);
    }

    void logout(Jwt jwt) {
        jdbc.sql("DELETE FROM refresh_session WHERE id = ? AND user_id = ?")
                .params(sessionId(jwt), userId(jwt)).update();
    }

    @Transactional
    void changePassword(Jwt jwt, String currentPassword, String newPassword) {
        if (!validNewPassword(newPassword)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Используйте минимум 12 символов и не более 72 байт в UTF-8.");
        }
        UUID userId = userId(jwt);
        var hash = jdbc.sql("SELECT password_hash FROM app_user WHERE id = ? FOR UPDATE")
                .param(userId).query(String.class).optional()
                .orElseThrow(() -> unauthorized("Сессия истекла. Войдите снова."));
        if (!matches(currentPassword, hash)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Неверный текущий пароль.");
        }
        jdbc.sql("UPDATE app_user SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?")
                .params(passwords.encode(newPassword), userId).update();
        jdbc.sql("DELETE FROM refresh_session WHERE user_id = ?").param(userId).update();
    }

    boolean hasActiveSession(Jwt jwt) {
        UUID sessionId;
        UUID userId;
        try {
            sessionId = sessionId(jwt);
            userId = userId(jwt);
        } catch (IllegalArgumentException | NullPointerException e) {
            return false;
        }
        return jdbc.sql("""
                SELECT EXISTS (SELECT 1 FROM refresh_session
                WHERE id = ? AND user_id = ? AND expires_at > CURRENT_TIMESTAMP)
                """)
                .params(sessionId, userId).query(Boolean.class).single();
    }

    private SessionTokens issueTokens(UUID sessionId, UUID userId, String username, String refreshToken) {
        var now = Instant.now();
        var claims = JwtClaimsSet.builder()
                .issuer(ISSUER).subject(userId.toString())
                .issuedAt(now).expiresAt(now.plus(ACCESS_LIFETIME))
                .id(UUID.randomUUID().toString()).claim("sid", sessionId.toString()).build();
        var header = JwsHeader.with(MacAlgorithm.HS256).build();
        String accessToken = jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return new SessionTokens(accessToken, refreshToken, username);
    }

    private boolean matches(String password, String hash) {
        return password.getBytes(StandardCharsets.UTF_8).length <= 72 && passwords.matches(password, hash);
    }

    private static boolean validNewPassword(String password) {
        return password.codePointCount(0, password.length()) >= 12
                && password.getBytes(StandardCharsets.UTF_8).length <= 72
                && !password.isBlank();
    }

    private static String newRefreshToken() {
        var bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String digest(String token) {
        try {
            var digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(token.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    private static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }

    private static UUID sessionId(Jwt jwt) {
        return UUID.fromString(jwt.getClaimAsString("sid"));
    }

    private static ResponseStatusException unauthorized(String message) {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED, message);
    }

    record SessionTokens(String accessToken, String refreshToken, String username) {}
    private record User(UUID id, String username, String passwordHash) {}
    private record ActiveSession(UUID id, UUID userId, String username) {}
}
