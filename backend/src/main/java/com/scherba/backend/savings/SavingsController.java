package com.scherba.backend.savings;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

import static com.scherba.backend.savings.SavingsDtos.*;

@RestController
@RequestMapping("/api/v1/savings/goals")
class SavingsController {
    private final SavingsService savings;

    SavingsController(SavingsService savings) {
        this.savings = savings;
    }

    @GetMapping
    List<Goal> goals(@AuthenticationPrincipal Jwt jwt) {
        return savings.goals(owner(jwt));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Goal create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody CreateGoal request) {
        return savings.createGoal(owner(jwt), request);
    }

    @PostMapping("/{id}/pause")
    Goal pause(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return savings.pause(owner(jwt), id);
    }

    @PostMapping("/{id}/resume")
    Goal resume(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return savings.resume(owner(jwt), id);
    }

    @PostMapping("/{id}/archive")
    Goal archive(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return savings.archive(owner(jwt), id);
    }

    @PostMapping("/{id}/operations")
    @ResponseStatus(HttpStatus.CREATED)
    Operation operation(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                        @Valid @RequestBody CreateOperation request,
                        @RequestHeader(value = "Idempotency-Key", required = false) UUID key) {
        return savings.createOperation(owner(jwt), id, request, key);
    }

    @GetMapping("/{id}/operations")
    List<Operation> history(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return savings.history(owner(jwt), id);
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
