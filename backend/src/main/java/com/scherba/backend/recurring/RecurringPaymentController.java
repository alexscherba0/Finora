package com.scherba.backend.recurring;

import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

import static com.scherba.backend.recurring.RecurringPaymentDtos.*;

@RestController
@RequestMapping("/api/v1/recurring-payments")
class RecurringPaymentController {
    private final RecurringPaymentService recurring;

    RecurringPaymentController(RecurringPaymentService recurring) {
        this.recurring = recurring;
    }

    @GetMapping
    List<Payment> payments(@AuthenticationPrincipal Jwt jwt) {
        return recurring.payments(owner(jwt));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    Payment create(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody Draft draft) {
        return recurring.create(owner(jwt), draft);
    }

    @PutMapping("/{id}")
    Payment update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @Valid @RequestBody Draft draft) {
        return recurring.update(owner(jwt), id, draft);
    }

    @PostMapping("/{id}/archive")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void archive(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        recurring.archive(owner(jwt), id);
    }

    @GetMapping("/calendar")
    List<Occurrence> calendar(@AuthenticationPrincipal Jwt jwt,
                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                              @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        return recurring.calendar(owner(jwt), from, to);
    }

    @PostMapping("/calendar/{id}/confirm")
    Occurrence confirm(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                       @Valid @RequestBody Confirmation request) {
        return recurring.confirm(owner(jwt), id, request.paidDate());
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
