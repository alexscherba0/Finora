package com.scherba.backend.budget;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.YearMonth;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.budget.BudgetDtos.*;

@RestController
@RequestMapping("/api/v1/budgets")
class BudgetController {
    private final BudgetService budgets;

    BudgetController(BudgetService budgets) {
        this.budgets = budgets;
    }

    @GetMapping
    List<Summary> list(@AuthenticationPrincipal Jwt jwt, @RequestParam(required = false) YearMonth month) {
        return budgets.list(owner(jwt), month);
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Summary create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Draft draft) {
        return budgets.create(owner(jwt), draft);
    }

    @PutMapping("/{id}")
    Summary update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody Draft draft) {
        return budgets.update(owner(jwt), id, draft);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        budgets.delete(owner(jwt), id);
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
