package com.scherba.backend;

import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

import static org.assertj.core.api.Assertions.assertThat;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "finora.auth.jwt-secret=Finora-integration-test-key-at-least-32-characters",
        "finora.frontend-origin=http://localhost:5173",
        "finora.nbrb.auto-sync-enabled=false"
})
@ActiveProfiles("local")
class BackendApplicationTests {
    private static final String PASSWORD = "Test-password-2026";
    private static final String NEW_PASSWORD = "Another-password-2026";
    private static final JsonMapper JSON = new JsonMapper();
    private static HttpServer nbrb;

    @LocalServerPort
    private int port;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private PasswordEncoder passwords;

    @DynamicPropertySource
    static void useLocalRateSource(DynamicPropertyRegistry registry) throws IOException {
        nbrb = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        nbrb.createContext("/exrates/rates", exchange -> {
            var query = exchange.getRequestURI().getRawQuery();
            var date = Pattern.compile("(?:^|&)ondate=(\\d{4}-\\d{2}-\\d{2})(?:&|$)").matcher(query == null ? "" : query);
            if (!date.find() || !query.contains("periodicity=0")) {
                exchange.sendResponseHeaders(400, -1);
                exchange.close();
                return;
            }
            byte[] rates = """
                    [
                      {"Cur_Abbreviation":"USD","Date":"%1$sT00:00:00","Cur_Scale":1,"Cur_OfficialRate":2.9900},
                      {"Cur_Abbreviation":"EUR","Date":"%1$sT00:00:00","Cur_Scale":1,"Cur_OfficialRate":3.1220},
                      {"Cur_Abbreviation":"PLN","Date":"%1$sT00:00:00","Cur_Scale":10,"Cur_OfficialRate":7.2140},
                      {"Cur_Abbreviation":"RUB","Date":"%1$sT00:00:00","Cur_Scale":100,"Cur_OfficialRate":3.6688},
                      {"Cur_Abbreviation":"JPY","Date":"%1$sT00:00:00","Cur_Scale":100,"Cur_OfficialRate":1.8768}
                    ]
                    """.formatted(date.group(1)).getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, rates.length);
            try (var output = exchange.getResponseBody()) {
                output.write(rates);
            }
        });
        nbrb.start();
        registry.add("finora.nbrb.rates-url", () -> "http://127.0.0.1:" + nbrb.getAddress().getPort() + "/exrates/rates");
    }

    @AfterAll
    static void stopLocalRateSource() {
        if (nbrb != null) nbrb.stop(0);
    }

    @Test
    void startsWithPostgresAndInitializesLiquibase() {
        assertThat(jdbcTemplate.queryForObject("select current_database()", String.class))
                .isNotBlank();
        assertThat(jdbcTemplate.queryForObject("select locked from databasechangeloglock where id = 1", Boolean.class))
                .isFalse();
    }

    @Test
    void healthEndpointIsPublicAndChecksDatabase() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var response = send(client, "/health", null, null);
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(response.body()).isEqualTo("{\"status\":\"ok\"}");
        }
    }

    @Test
    void requiresAuthenticationForAccounts() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            assertThat(send(client, "/accounts", null, null).statusCode()).isEqualTo(401);
        }
    }

    @Test
    void accountsAndTransactionsArePersistentAndIsolatedBetweenUsers() throws Exception {
        UUID owner = createTestUser();
        UUID other = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String ownerAccess = login(client, owner, PASSWORD).get("accessToken").asText();
            String otherAccess = login(client, other, PASSWORD).get("accessToken").asText();
            var created = post(client, "/accounts", ownerAccess,
                    Map.of("name", "My account", "currency", "BYN", "initialBalance", "25.10"), 201);
            String accountId = created.get("id").asText();

            var categories = get(client, "/categories", ownerAccess);
            String incomeCategory = categoryId(categories, "INCOME");
            String expenseCategory = categoryId(categories, "EXPENSE");
            post(client, "/transactions", ownerAccess, operation(accountId, incomeCategory, "INCOME", "110.20"), 201);
            post(client, "/transactions", ownerAccess, operation(accountId, expenseCategory, "EXPENSE", "7.03"), 201);

            String refreshedLogin = login(client, owner, PASSWORD).get("accessToken").asText();
            var accounts = get(client, "/accounts", refreshedLogin);
            assertThat(accounts.size()).isEqualTo(1);
            assertThat(accounts.get(0).get("balance").asText()).isEqualTo("128.27");
            assertThat(get(client, "/transactions?accountId=" + accountId, refreshedLogin).size()).isEqualTo(2);
            assertThat(get(client, "/accounts", otherAccess).size()).isZero();
            assertThat(get(client, "/transactions", otherAccess).size()).isZero();
            assertThat(send(client, "/transactions?accountId=" + accountId, otherAccess, null).statusCode()).isEqualTo(404);
            assertThat(send(client, "/transactions", otherAccess,
                    operation(accountId, expenseCategory, "EXPENSE", "1.00")).statusCode()).isEqualTo(404);
            assertThat(send(client, "/transactions", ownerAccess,
                    operation(accountId, incomeCategory, "EXPENSE", "1.00")).statusCode()).isEqualTo(400);
            assertThat(send(client, "/transactions", ownerAccess,
                    operation(accountId, expenseCategory, "EXPENSE", "0.001")).statusCode()).isEqualTo(400);
            assertThat(get(client, "/accounts", ownerAccess).get(0).get("balance").asText()).isEqualTo("128.27");
        } finally {
            deleteTestUser(owner);
            deleteTestUser(other);
        }
    }

    @Test
    void rotatesRefreshTokensAndRevokesSessionsOnLogoutAndPasswordChange() throws Exception {
        UUID user = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            var session = login(client, user, PASSWORD);
            var originalRefresh = Map.of("refreshToken", session.get("refreshToken").asText());
            var renewed = post(client, "/auth/refresh", null, originalRefresh, 200);
            assertThat(send(client, "/auth/refresh", null, originalRefresh).statusCode()).isEqualTo(401);

            String renewedAccess = renewed.get("accessToken").asText();
            assertThat(send(client, "/auth/logout", renewedAccess, Map.of()).statusCode()).isEqualTo(204);
            assertThat(send(client, "/accounts", renewedAccess, null).statusCode()).isEqualTo(401);
            assertThat(send(client, "/auth/refresh", null,
                    Map.of("refreshToken", renewed.get("refreshToken").asText())).statusCode()).isEqualTo(401);

            var first = login(client, user, PASSWORD);
            var second = login(client, user, PASSWORD);
            assertThat(send(client, "/auth/password", first.get("accessToken").asText(),
                    Map.of("currentPassword", "wrong", "newPassword", NEW_PASSWORD)).statusCode()).isEqualTo(400);
            assertThat(send(client, "/auth/password", first.get("accessToken").asText(),
                    Map.of("currentPassword", PASSWORD, "newPassword", NEW_PASSWORD)).statusCode()).isEqualTo(204);
            assertThat(send(client, "/accounts", second.get("accessToken").asText(), null).statusCode()).isEqualTo(401);
            assertThat(send(client, "/auth/refresh", null,
                    Map.of("refreshToken", second.get("refreshToken").asText())).statusCode()).isEqualTo(401);
            assertThat(send(client, "/auth/login", null,
                    Map.of("username", user.toString(), "password", PASSWORD)).statusCode()).isEqualTo(401);
            assertThat(login(client, user, NEW_PASSWORD).get("username").asText()).isEqualTo(user.toString());
        } finally {
            deleteTestUser(user);
        }
    }

    @Test
    void editsAndDeletesOperationsAndDeduplicatesConcurrentSubmissions() throws Exception {
        UUID owner = createTestUser();
        UUID other = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String access = login(client, owner, PASSWORD).get("accessToken").asText();
            String otherAccess = login(client, other, PASSWORD).get("accessToken").asText();
            String account = createAccount(client, access, "Кошелёк", "BYN", "100.00");
            var category = post(client, "/categories", access,
                    Map.of("name", "Хозяйство", "type", "EXPENSE"), 201);
            var child = post(client, "/categories", access, Map.of("name", "Ремонт", "type", "EXPENSE",
                    "parentId", category.get("id").asText()), 201);
            String categoryId = child.get("id").asText();
            assertThat(get(client, "/categories", otherAccess).toString()).doesNotContain(categoryId);

            var body = operation(account, categoryId, "EXPENSE", "7.00");
            String key = UUID.randomUUID().toString();
            var request = request("/transactions", access, "POST", body).header("Idempotency-Key", key).build();
            var first = client.sendAsync(request, HttpResponse.BodyHandlers.ofString());
            var second = client.sendAsync(request, HttpResponse.BodyHandlers.ofString());
            assertThat(first.join().statusCode()).isEqualTo(201);
            assertThat(second.join().statusCode()).isEqualTo(201);
            String transaction = JSON.readTree(first.join().body()).get("id").asText();
            assertThat(JSON.readTree(second.join().body()).get("id").asText()).isEqualTo(transaction);
            assertThat(balance(client, access, account)).isEqualTo("93.00");

            var conflict = request("/transactions", access, "POST", operation(account, categoryId, "EXPENSE", "6.00"))
                    .header("Idempotency-Key", key).build();
            assertThat(client.send(conflict, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(409);
            String path = "/transactions/" + transaction;
            assertThat(send(client, path, otherAccess, "PUT", body).statusCode()).isEqualTo(404);
            assertThat(send(client, path, access, "PUT", operation(account, categoryId, "EXPENSE", "5.00")).statusCode())
                    .isEqualTo(200);
            assertThat(balance(client, access, account)).isEqualTo("95.00");

            var page = get(client, "/transactions/page?accountId=" + account + "&query=Integration&type=EXPENSE"
                    + "&sort=amountDesc&page=0&size=1", access);
            assertThat(page.get("total").asInt()).isEqualTo(1);
            assertThat(page.get("items").get(0).get("id").asText()).isEqualTo(transaction);
            assertThat(get(client, "/transactions/page?page=1&size=1", access).get("items").size()).isZero();

            var renamed = send(client, "/categories/" + categoryId, access, "PUT", Map.of(
                    "name", "Ремонт и материалы", "type", "EXPENSE", "parentId", category.get("id").asText()));
            assertThat(renamed.statusCode()).isEqualTo(200);
            assertThat(send(client, "/categories/" + category.get("id").asText() + "/archive", access, Map.of())
                    .statusCode()).isEqualTo(204);
            assertThat(send(client, "/transactions", access, body).statusCode()).isEqualTo(400);
            assertThat(get(client, "/transactions?accountId=" + account, access).get(0).get("categoryName").asText())
                    .isEqualTo("Ремонт и материалы");

            assertThat(send(client, "/accounts/" + account, access, "PUT",
                    Map.of("name", "Резерв", "initialBalance", "110.00")).statusCode()).isEqualTo(200);
            assertThat(balance(client, access, account)).isEqualTo("105.00");
            assertThat(send(client, "/accounts/" + account + "/archive", access, Map.of()).statusCode()).isEqualTo(204);
            assertThat(get(client, "/transactions?accountId=" + account, access).size()).isEqualTo(1);
            assertThat(send(client, "/transactions", access, body).statusCode()).isIn(400, 409);
            assertThat(send(client, path, otherAccess, "DELETE", null).statusCode()).isEqualTo(404);
            assertThat(send(client, path, access, "DELETE", null).statusCode()).isEqualTo(204);
            assertThat(client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(201);
            assertThat(get(client, "/transactions?accountId=" + account, access).size()).isZero();
            assertThat(balance(client, access, account)).isEqualTo("110.00");
        } finally {
            deleteTestUser(owner);
            deleteTestUser(other);
        }
    }

    @Test
    void analyticsReconcilesTransfersFeesSavingsAndIsolatesUsers() throws Exception {
        UUID owner = createTestUser();
        UUID other = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String access = login(client, owner, PASSWORD).get("accessToken").asText();
            String otherAccess = login(client, other, PASSWORD).get("accessToken").asText();
            String byn = createAccount(client, access, "Расчётный BYN", "BYN", "100.00");
            String usd = createAccount(client, access, "Счёт USD", "USD", "20.00");
            var expenseCategory = post(client, "/categories", access,
                    Map.of("name", "Покупки для аналитики", "type", "EXPENSE"), 201);
            String date = LocalDate.now(ZoneId.of("Europe/Minsk")).toString();
            String incomeCategory = categoryId(get(client, "/categories", access), "INCOME");

            post(client, "/transactions", access, Map.of(
                    "accountId", byn, "categoryId", incomeCategory,
                    "type", "INCOME", "amount", "50.00", "date", date), 201);
            post(client, "/transactions", access, Map.of(
                    "accountId", usd, "categoryId", incomeCategory,
                    "type", "INCOME", "amount", "5.00", "date", date), 201);
            post(client, "/transactions", access, Map.of(
                    "accountId", byn, "categoryId", expenseCategory.get("id").asText(),
                    "type", "EXPENSE", "amount", "10.00", "date", date), 201);
            post(client, "/transfers", access, transfer(byn, usd, "20.00", "6.00", "2.00"), 201);
            setManualRate(client, access, "USD", date, "3");

            var goal = post(client, "/savings/goals", access, Map.of(
                    "name", "Резерв аналитики", "targetAmount", "50.00", "currency", "BYN",
                    "targetDate", LocalDate.now(ZoneId.of("Europe/Minsk")).plusMonths(6).toString(),
                    "priority", "MEDIUM"), 201);
            var deposit = request("/savings/goals/" + goal.get("id").asText() + "/operations", access, "POST",
                    Map.of("accountId", byn, "type", "DEPOSIT", "amount", "15.00", "date", date))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(deposit, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(201);

            var report = get(client, "/analytics?from=" + date + "&to=" + date, access);
            assertThat(report.get("income").get("total").asText()).isEqualTo("65.00");
            assertThat(report.get("expense").get("total").asText()).isEqualTo("12.00");
            assertThat(report.get("expensesByCategory").toString()).contains("10.00", "2.00");
            assertThat(report.get("monthly").get(0).get("income").get("total").asText()).isEqualTo("65.00");
            assertThat(report.get("monthly").get(0).get("expense").get("total").asText()).isEqualTo("12.00");
            assertThat(report.get("currencies").toString()).contains("\"balance\":\"118.00\"", "\"balance\":\"31.00\"");
            assertThat(report.get("accounts").toString()).contains("\"total\":\"93.00\"", "\"total\":\"118.00\"");
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo("211.00");
            assertThat(get(client, "/capital", access).get("availableTotal").asText()).isEqualTo("196.00");
            assertThat(get(client, "/transactions/page", access).get("total").asInt()).isEqualTo(5);
            assertThat(get(client, "/savings/goals", access).get(0).get("balance").asText()).isEqualTo("15.00");

            var otherReport = get(client, "/analytics?from=" + date + "&to=" + date, otherAccess);
            assertThat(otherReport.get("income").get("total").asText()).isEqualTo("0.00");
            assertThat(otherReport.get("expense").get("total").asText()).isEqualTo("0.00");
            assertThat(otherReport.get("expensesByCategory")).isEmpty();
            assertThat(otherReport.get("accounts")).isEmpty();
        } finally {
            deleteTestUser(owner);
            deleteTestUser(other);
        }
    }

    @Test
    void transfersKeepHistoricalAmountsAndFeesAreSeparateExpenses() throws Exception {
        UUID owner = createTestUser();
        UUID other = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String access = login(client, owner, PASSWORD).get("accessToken").asText();
            String otherAccess = login(client, other, PASSWORD).get("accessToken").asText();
            String source = createAccount(client, access, "Карта BYN", "BYN", "100.00");
            String target = createAccount(client, access, "Карта USD", "USD", "10.00");
            String foreignAccount = createAccount(client, otherAccess, "Чужой счёт", "USD", "0.00");
            assertThat(send(client, "/transfers", access, transfer(source, foreignAccount, "30.00", "10.00", "2.00"))
                    .statusCode()).isEqualTo(404);

            var transfer = post(client, "/transfers", access, transfer(source, target, "30.00", "10.00", "2.00"), 201);
            String transferId = transfer.get("id").asText();
            String storedRate = transfer.get("exchangeRate").asText();
            assertThat(transfer.get("type").asText()).isEqualTo("TRANSFER");
            assertThat(balance(client, access, source)).isEqualTo("68.00");
            assertThat(balance(client, access, target)).isEqualTo("20.00");

            var expense = get(client, "/transactions/page?type=EXPENSE", access).get("items");
            assertThat(expense.size()).isEqualTo(1);
            assertThat(expense.get(0).get("amount").asText()).isEqualTo("2.00");
            assertThat(expense.get(0).get("transferId").asText()).isEqualTo(transferId);
            assertThat(get(client, "/transactions/page?type=INCOME", access).get("total").asInt()).isZero();

            String date = LocalDate.now(ZoneId.of("Europe/Minsk")).toString();
            var capital = get(client, "/capital", access);
            var rateExists = jdbcTemplate.queryForObject("""
                    SELECT EXISTS (SELECT 1 FROM official_exchange_rate WHERE currency = 'USD' AND rate_date <= ?)
                    """, Boolean.class, LocalDate.parse(date));
            if (!Boolean.TRUE.equals(rateExists)) {
                assertThat(capital.get("total").isNull()).isTrue();
                assertThat(capital.get("missingCurrencies").get(0).asText()).isEqualTo("USD");
            }
            setManualRate(client, access, "USD", date, "3");
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo("128.00");
            setManualRate(client, access, "USD", date, "4");
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo("148.00");
            var reloaded = get(client, "/transactions/page?type=TRANSFER", access).get("items").get(0);
            assertThat(reloaded.get("amount").asText()).isEqualTo("30.00");
            assertThat(reloaded.get("targetAmount").asText()).isEqualTo("10.00");
            assertThat(reloaded.get("exchangeRate").asText()).isEqualTo(storedRate);
            assertThat(send(client, "/currency-settings", access, "PUT", Map.of("baseCurrency", "USD")).statusCode())
                    .isEqualTo(200);
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo("37.00");
            assertThat(get(client, "/rates?currency=USD&from=" + date + "&to=" + date, otherAccess).toString())
                    .doesNotContain("MANUAL");

            assertThat(send(client, "/transfers/" + transferId, access, "PUT",
                    transfer(source, target, "20.00", "5.00", "1.00")).statusCode()).isEqualTo(200);
            assertThat(balance(client, access, source)).isEqualTo("79.00");
            assertThat(balance(client, access, target)).isEqualTo("15.00");
            assertThat(send(client, "/transfers/" + transferId, access, "DELETE", null).statusCode()).isEqualTo(204);
            assertThat(balance(client, access, source)).isEqualTo("100.00");
            assertThat(balance(client, access, target)).isEqualTo("10.00");
            assertThat(get(client, "/transactions", access).size()).isZero();
        } finally {
            deleteTestUser(owner);
            deleteTestUser(other);
        }
    }

    @Test
    void savingsOperationsAreAtomicIdempotentAndIsolatedFromExpensesAndCapital() throws Exception {
        UUID owner = createTestUser();
        UUID other = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String access = login(client, owner, PASSWORD).get("accessToken").asText();
            String otherAccess = login(client, other, PASSWORD).get("accessToken").asText();
            String account = createAccount(client, access, "Карта для накоплений", "BYN", "200.00");
            LocalDate targetDate = LocalDate.now(ZoneId.of("Europe/Minsk")).plusMonths(12);
            var goal = post(client, "/savings/goals", access, Map.of(
                    "name", "Отпуск", "targetAmount", "150.00", "currency", "BYN",
                    "targetDate", targetDate.toString(), "priority", "HIGH"), 201);
            String goalId = goal.get("id").asText();
            assertThat(goal.get("progressPercent").asText()).isEqualTo("0.00");
            assertThat(goal.get("monthlyContribution").asText()).isEqualTo("12.50");

            var depositBody = Map.of("accountId", account, "type", "DEPOSIT", "amount", "50.00",
                    "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString());
            String depositKey = UUID.randomUUID().toString();
            var depositRequest = request("/savings/goals/" + goalId + "/operations", access, "POST", depositBody)
                    .header("Idempotency-Key", depositKey).build();
            var before = get(client, "/capital", access);
            var firstDeposit = client.sendAsync(depositRequest, HttpResponse.BodyHandlers.ofString()).join();
            var repeatedDeposit = client.sendAsync(depositRequest, HttpResponse.BodyHandlers.ofString()).join();
            assertThat(firstDeposit.statusCode()).isEqualTo(201);
            assertThat(repeatedDeposit.statusCode()).isEqualTo(201);
            String operationId = JSON.readTree(firstDeposit.body()).get("id").asText();
            assertThat(JSON.readTree(repeatedDeposit.body()).get("id").asText()).isEqualTo(operationId);
            assertThat(client.send(request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "DEPOSIT", "amount", "40.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", depositKey).build(), HttpResponse.BodyHandlers.discarding()).statusCode())
                    .isEqualTo(409);

            assertThat(balance(client, access, account)).isEqualTo("200.00");
            assertThat(get(client, "/transactions/page", access).get("total").asInt()).isZero();
            var afterDeposit = get(client, "/capital", access);
            assertThat(afterDeposit.get("total").asText()).isEqualTo(before.get("total").asText());
            assertThat(afterDeposit.get("availableTotal").asText()).isEqualTo("150.00");
            var savedGoal = get(client, "/savings/goals", access).get(0);
            assertThat(savedGoal.get("balance").asText()).isEqualTo("50.00");
            assertThat(savedGoal.get("progressPercent").asText()).isEqualTo("33.33");
            assertThat(savedGoal.get("reserves").get(0).get("accountId").asText()).isEqualTo(account);
            assertThat(get(client, "/savings/goals/" + goalId + "/operations", access).size()).isEqualTo(1);

            var withdrawal = Map.of("accountId", account, "type", "WITHDRAWAL", "amount", "20.00",
                    "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString());
            var withdrawalResponse = client.send(request("/savings/goals/" + goalId + "/operations", access, "POST", withdrawal)
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build(), HttpResponse.BodyHandlers.ofString());
            assertThat(withdrawalResponse.statusCode()).isEqualTo(201);
            var withdrawn = JSON.readTree(withdrawalResponse.body());
            assertThat(balance(client, access, account)).isEqualTo("200.00");
            assertThat(get(client, "/savings/goals", access).get(0).get("balance").asText()).isEqualTo("30.00");
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo(before.get("total").asText());
            assertThat(get(client, "/capital", access).get("availableTotal").asText()).isEqualTo("170.00");

            assertThat(send(client, "/savings/goals/" + goalId + "/pause", access, Map.of()).statusCode()).isEqualTo(200);
            var rejectedDeposit = request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "DEPOSIT", "amount", "1.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(rejectedDeposit, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(400);
            assertThat(get(client, "/savings/goals", otherAccess).size()).isZero();
            assertThat(send(client, "/savings/goals/" + goalId + "/operations", otherAccess, null).statusCode())
                    .isEqualTo(404);
            var insufficientDeposit = request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "DEPOSIT", "amount", "500.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(insufficientDeposit, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(400);
            var pausedWithdrawal = request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "WITHDRAWAL", "amount", "5.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(pausedWithdrawal, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(201);
            assertThat(balance(client, access, account)).isEqualTo("200.00");
            assertThat(withdrawn.get("type").asText()).isEqualTo("WITHDRAWAL");
            assertThat(send(client, "/savings/goals/" + goalId + "/archive", access, Map.of()).statusCode()).isEqualTo(400);
            assertThat(send(client, "/savings/goals/" + goalId + "/resume", access, Map.of()).statusCode()).isEqualTo(200);
            var completionDeposit = request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "DEPOSIT", "amount", "125.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(completionDeposit, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(201);
            assertThat(send(client, "/savings/goals/" + goalId + "/archive", access, Map.of()).statusCode()).isEqualTo(200);
            var archivedWithdrawal = request("/savings/goals/" + goalId + "/operations", access, "POST",
                    Map.of("accountId", account, "type", "WITHDRAWAL", "amount", "10.00",
                            "date", LocalDate.now(ZoneId.of("Europe/Minsk")).toString()))
                    .header("Idempotency-Key", UUID.randomUUID().toString()).build();
            assertThat(client.send(archivedWithdrawal, HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(201);
            assertThat(balance(client, access, account)).isEqualTo("200.00");
            assertThat(get(client, "/capital", access).get("total").asText()).isEqualTo(before.get("total").asText());

            assertThat(send(client, "/accounts/" + account + "/availability", access, "PUT",
                    Map.of("excludedFromAvailable", true)).statusCode()).isEqualTo(200);
            var excluded = get(client, "/capital", access);
            assertThat(excluded.get("total").asText()).isEqualTo(before.get("total").asText());
            assertThat(excluded.get("availableTotal").asText()).isEqualTo("0.00");
        } finally {
            deleteTestUser(owner);
            deleteTestUser(other);
        }
    }

    @Test
    void importsNbrbRatesPerUnitAndMakesThemAvailableInHistory() throws Exception {
        var date = jdbcTemplate.queryForObject("""
                SELECT CAST(candidate AS date) FROM generate_series(
                    DATE '2016-07-01', CURRENT_DATE, INTERVAL '1 day') AS candidate
                WHERE NOT EXISTS (SELECT 1 FROM official_exchange_rate WHERE rate_date = CAST(candidate AS date))
                ORDER BY candidate LIMIT 1
                """, LocalDate.class);
        UUID owner = createTestUser();
        try (HttpClient client = HttpClient.newHttpClient()) {
            String access = login(client, owner, PASSWORD).get("accessToken").asText();
            var response = send(client, "/rates/sync", access, Map.of("date", date.toString()));
            assertThat(response.statusCode()).isEqualTo(200);
            assertThat(get(client, "/currencies", access).size()).isEqualTo(5);
            var rubHistory = get(client, "/rates?currency=RUB&from=" + date + "&to=" + date, access);
            assertThat(rubHistory.size()).isEqualTo(1);
            assertThat(rubHistory.get(0).get("source").asText()).isEqualTo("NBRB");
            assertThat(new java.math.BigDecimal(rubHistory.get(0).get("rate").asText())).isEqualByComparingTo("0.036688");
            assertThat(send(client, "/rates/sync", access, Map.of("date", date.toString())).statusCode()).isEqualTo(200);
            assertThat(get(client, "/rates?currency=RUB&from=" + date + "&to=" + date, access).size()).isEqualTo(1);
        } finally {
            jdbcTemplate.update("DELETE FROM official_exchange_rate WHERE rate_date = ?", date);
            deleteTestUser(owner);
        }
    }

    @Test
    void restrictsCorsToConfiguredFrontendOrigin() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var accepted = preflight(client, "http://localhost:5173");
            assertThat(accepted.statusCode()).isEqualTo(200);
            assertThat(accepted.headers().firstValue("Access-Control-Allow-Origin")).contains("http://localhost:5173");
            assertThat(accepted.headers().firstValue("Access-Control-Allow-Headers").orElse(""))
                    .containsIgnoringCase("Idempotency-Key");
            var rejected = preflight(client, "https://other.example");
            assertThat(rejected.statusCode()).isEqualTo(403);
            assertThat(rejected.headers().firstValue("Access-Control-Allow-Origin")).isEmpty();
        }
    }

    private UUID createTestUser() {
        UUID id = UUID.randomUUID();
        jdbcTemplate.update("INSERT INTO app_user (id, username, password_hash) VALUES (?, ?, ?)",
                id, id.toString(), passwords.encode(PASSWORD));
        return id;
    }

    private void deleteTestUser(UUID id) {
        jdbcTemplate.update("DELETE FROM savings_operation WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM savings_goal WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM account_transaction WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM ledger_transfer WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM category WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM account WHERE owner_id = ?", id);
        jdbcTemplate.update("DELETE FROM app_user WHERE id = ?", id);
    }

    private JsonNode login(HttpClient client, UUID user, String password) throws Exception {
        return post(client, "/auth/login", null, Map.of("username", user.toString(), "password", password), 200);
    }

    private String createAccount(HttpClient client, String token, String name, String currency, String balance) throws Exception {
        return post(client, "/accounts", token, Map.of("name", name, "currency", currency, "initialBalance", balance), 201)
                .get("id").asText();
    }

    private String balance(HttpClient client, String token, String accountId) throws Exception {
        for (JsonNode account : get(client, "/accounts", token)) {
            if (accountId.equals(account.get("id").asText())) {
                return account.get("balance").asText();
            }
        }
        throw new AssertionError("Account is not visible: " + accountId);
    }

    private Map<String, String> transfer(String account, String target, String amount, String targetAmount, String fee) {
        return Map.of("accountId", account, "targetAccountId", target, "amount", amount,
                "targetAmount", targetAmount, "fee", fee, "date", "2026-12-11", "note", "Integration transfer");
    }

    private void setManualRate(HttpClient client, String token, String currency, String date, String rate) throws Exception {
        assertThat(send(client, "/rates/manual", token, "PUT", Map.of("currency", currency, "date", date, "rate", rate))
                .statusCode()).isEqualTo(200);
    }

    private String categoryId(JsonNode categories, String type) {
        for (JsonNode category : categories) {
            if (type.equals(category.get("type").asText())) {
                return category.get("id").asText();
            }
        }
        throw new AssertionError("Missing category for " + type);
    }

    private Map<String, String> operation(String account, String category, String type, String amount) {
        return Map.of("accountId", account, "categoryId", category, "type", type,
                "amount", amount, "date", "2026-12-11", "note", "Integration test");
    }

    private JsonNode get(HttpClient client, String path, String token) throws Exception {
        var response = send(client, path, token, null);
        assertThat(response.statusCode()).as("GET %s", path).isEqualTo(200);
        return JSON.readTree(response.body());
    }

    private JsonNode post(HttpClient client, String path, String token, Map<String, ?> body, int status) throws Exception {
        var response = send(client, path, token, body);
        assertThat(response.statusCode()).as("POST %s", path).isEqualTo(status);
        return JSON.readTree(response.body());
    }

    private HttpResponse<String> send(HttpClient client, String path, String token, Map<String, ?> body) throws Exception {
        return send(client, path, token, body == null ? "GET" : "POST", body);
    }

    private HttpResponse<String> send(HttpClient client, String path, String token, String method, Map<String, ?> body) throws Exception {
        return client.send(request(path, token, method, body).build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpRequest.Builder request(String path, String token, String method, Map<String, ?> body) {
        var request = request(path);
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        if (body != null) {
            request.header("Content-Type", "application/json");
        }
        return request.method(method, body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body)));
    }

    private HttpResponse<Void> preflight(HttpClient client, String origin) throws Exception {
        var request = request("/accounts").header("Origin", origin)
                .header("Access-Control-Request-Method", "PUT")
                .header("Access-Control-Request-Headers", "authorization,content-type,idempotency-key")
                .method("OPTIONS", HttpRequest.BodyPublishers.noBody()).build();
        return client.send(request, HttpResponse.BodyHandlers.discarding());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/v1" + path));
    }

}
