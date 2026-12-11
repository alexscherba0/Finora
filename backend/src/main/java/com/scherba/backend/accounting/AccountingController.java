package com.scherba.backend.accounting;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.accounting.AccountingDtos.*;

@RestController
@RequestMapping("/api/v1")
class AccountingController {
    private final AccountingService accounting;
    private final LedgerCatalog catalog;

    AccountingController(AccountingService accounting, LedgerCatalog catalog) {
        this.accounting = accounting;
        this.catalog = catalog;
    }

    @GetMapping("/accounts")
    List<Account> accounts(@AuthenticationPrincipal Jwt jwt) {
        return catalog.accounts(owner(jwt));
    }

    @PostMapping("/accounts")
    @ResponseStatus(HttpStatus.CREATED)
    Account createAccount(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateAccount request) {
        return catalog.createAccount(owner(jwt), request);
    }

    @PutMapping("/accounts/{id}")
    Account updateAccount(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                          @Valid @RequestBody UpdateAccount request) {
        return catalog.updateAccount(owner(jwt), id, request);
    }

    @PostMapping("/accounts/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archiveAccount(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        catalog.archiveAccount(owner(jwt), id);
    }

    @PutMapping("/accounts/{id}/availability")
    Account setAccountAvailability(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                   @Valid @RequestBody AccountAvailability request) {
        return catalog.setAccountAvailability(owner(jwt), id, request);
    }

    @GetMapping("/categories")
    List<Category> categories(@AuthenticationPrincipal Jwt jwt) {
        return catalog.categories(owner(jwt));
    }

    @PostMapping("/categories")
    @ResponseStatus(HttpStatus.CREATED)
    Category createCategory(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SaveCategory request) {
        return catalog.createCategory(owner(jwt), request);
    }

    @PutMapping("/categories/{id}")
    Category updateCategory(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody SaveCategory request) {
        return catalog.updateCategory(owner(jwt), id, request);
    }

    @PostMapping("/categories/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archiveCategory(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        catalog.archiveCategory(owner(jwt), id);
    }

    @GetMapping("/transactions")
    List<Transaction> transactions(@AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) UUID accountId) {
        return accounting.transactions(owner(jwt), accountId);
    }

    @GetMapping("/transactions/page")
    HistoryPage history(@AuthenticationPrincipal Jwt jwt,
                        @RequestParam(required = false) UUID accountId,
                        @RequestParam(required = false) String query,
                        @RequestParam(required = false) TransactionType type,
                        @RequestParam(required = false) UUID categoryId,
                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                        @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                        @RequestParam(defaultValue = "dateDesc") HistorySort sort,
                        @RequestParam(defaultValue = "0") int page,
                        @RequestParam(defaultValue = "20") int size) {
        return accounting.transactionPage(owner(jwt), new HistoryFilter(accountId, query, type, categoryId, from, to, sort, page, size));
    }

    @PostMapping("/transactions")
    @ResponseStatus(HttpStatus.CREATED)
    Transaction createTransaction(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateTransaction request,
                                  @RequestHeader(value = "Idempotency-Key", required = false) UUID key) {
        return accounting.createTransaction(owner(jwt), request, key);
    }

    @PutMapping("/transactions/{id}")
    Transaction updateTransaction(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                  @Valid @RequestBody CreateTransaction request) {
        return accounting.updateTransaction(owner(jwt), id, request);
    }

    @DeleteMapping("/transactions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteTransaction(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        accounting.deleteTransaction(owner(jwt), id);
    }

    @PostMapping("/transfers")
    @ResponseStatus(HttpStatus.CREATED)
    Transaction createTransfer(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody SaveTransfer request,
                               @RequestHeader(value = "Idempotency-Key", required = false) UUID key) {
        return accounting.createTransfer(owner(jwt), request, key);
    }

    @PutMapping("/transfers/{id}")
    Transaction updateTransfer(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody SaveTransfer request) {
        return accounting.updateTransfer(owner(jwt), id, request);
    }

    @DeleteMapping("/transfers/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void deleteTransfer(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        accounting.deleteTransfer(owner(jwt), id);
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}

