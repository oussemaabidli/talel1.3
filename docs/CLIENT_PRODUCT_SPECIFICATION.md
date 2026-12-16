# Talel — Client Product Specification

**Status:** Approved product decisions  
**Scope:** Client application redesign  
**Purpose:** Authoritative reference for Client UX, functionality, and visual redesign.

This document records the 55 Client product decisions agreed during the Talel redesign discussions. It is the source of truth for the Client redesign. The existing Client interface audit describes current implementation and must not override these decisions.

## 1. Overall Experience and Navigation

1. **Design direction:** Automotive-inspired interface.
2. **Color palette:** Black and red, using:
   - Primary black: `#101010`
   - Secondary dark: `#292929`
   - Accent red: `#DC2626`
   - Light background: `#F4F4F4`
3. **Navigation:** Hybrid navigation:
   - Left sidebar: Dashboard, My Requests, Offers, Orders, Notifications, Support.
   - Top bar: Global search, quick actions, notification indicator, profile menu.
   - Responsive mobile navigation.

## 2. Profile and Vehicle Garage

4. **Profile structure:** Profile overview with dedicated settings pages.
5. **Dashboard:** Show identity and account status, saved vehicle count, request activity, active orders, profile completion, and shortcuts.
6. **Garage layout:** Featured primary vehicle with compact cards for additional vehicles.
7. **Adding a vehicle:** Guided multi-step process.
8. **Vehicle information:** Support make, model, generation, year, engine, fuel, transmission, and version.
9. **VIN and registration:** A saved vehicle may omit its VIN, but every new request requires the client to enter a valid VIN manually, including when choosing a saved vehicle. Registration photos remain optional. Keep VIN private to the owner and do not expose it to sellers by default.
10. **Primary vehicle:** The client manually selects one primary vehicle and can change it at any time.
11. **Vehicle selection during requests:** Automatically select the primary vehicle. The client can switch vehicles or add a vehicle without leaving the request wizard or losing progress.

## 3. Request Creation

12. **Request wizard:** Guided multi-step flow, with one focused step per screen. Preserve progress when navigating backward or switching vehicles.
13. **Part identification:** Combine category navigation and intelligent search. Allow selection of a matching part or manual description for unlisted or unusual parts.
14. **Unlisted parts:** Allow immediate custom request creation and separately submit a catalog suggestion for Host review.
15. **Part condition:** Support New, Used, and Refurbished.
16. **Multiple acceptable conditions:** Clients can select multiple acceptable conditions. Sellers must specify the actual condition in each offer.
17. **Quantity:** One required quantity field, minimum 1, maximum configurable, with increment/decrement controls. No unit field.
18. **Technical notes:** One optional free-text field for additional technical specifications.
19. **Photos:** Optional, maximum 5 images, with preview, removal, and drag-and-drop support. Supported formats: JPEG, PNG, WebP. Maximum 5 MB per image.
20. **Budget:** Optional maximum budget in TND. Respect existing validation limits and make the budget visible to sellers as pricing guidance.
21. **Delivery:** Home delivery only. Require a delivery phone number, prefill it from the Client profile, and allow request-specific edits. Keep it private from marketplace listings and disclose it only to the Seller whose offer the Client accepts.
22. **Delivery address:** Use the primary saved address by default. Allow selection or addition of another address during the wizard without losing progress. Allow changing the primary address in Profile settings.
23. **Urgency:** No urgency field. Sellers communicate estimated delivery time in their offers.
24. **Review:** Provide a complete, editable request summary before submission.
25. **Success screen:** Show a dedicated success screen with animation, request reference number, summary, and a View Request action.
26. **Request status:** Display a visual status timeline based exclusively on actual backend statuses. Do not invent statuses.

## 4. Notifications

27. **Notification channels:** In-app notifications plus email notifications for important events.
28. **Email scope:** Essential events only:
   - New offers.
   - Offer acceptance or rejection.
   - Important order updates.
   - Security alerts.
   No marketing or routine email notifications.
29. **Notification center:** Simple in-app center with unread indicators, timestamps, mark-as-read, and mark-all-as-read.
30. **Notification navigation:** Clicking a notification marks it as read and opens the relevant page.

## 5. Profile Settings and Account Management

31. **Settings:** Provide advanced account settings.
32. **Email and phone:** Both are immutable. Do not provide an option to change either.
33. **Editable personal information:** First name, last name, and profile picture.
34. **Address management:** Add, edit, and delete addresses. Support Home, Work, and Other labels, delivery instructions, and one primary/default address.
35. **Security page:** Provide password change and a view of active sessions.
36. **Verification versus completion:** Show two separate indicators:
   - Account verification status.
   - Optional profile completion.
   
   Profile completion must never grant or imply verified status.
37. **Historical vehicle data:** Editing a saved vehicle must not rewrite historical request or order information. Preserve historical snapshots. Prevent deletion while linked to active requests or orders.
38. **Vehicle deletion protection:** If deletion is attempted while a vehicle is linked to active requests or orders, block the action and explain which requests or orders use it.

## 6. Requests and Global Search

39. **Draft saving:** Automatically save drafts and provide a manual Save Draft action. Allow resuming later and preserve fields and photos where technically supported. Never submit a request without explicit confirmation.
40. **Draft limit:** Unlimited drafts.
41. **Duplicate warning:** Warn about a possible duplicate request, showing the existing request reference and status. Allow opening the existing request or continuing. Never automatically block submission.
42. **Global search coverage:** Search requests, offers, orders, and notifications. Do not include the public catalog.
43. **Search experience:** Provide live suggestions while typing and a dedicated results page when Enter is pressed. Results should be categorized and directly navigable.

## 7. Orders and Shared Interactions

44. **Accepted order record:** Show accepted offer details. Do not show fulfillment progress, delivery history, a Client–Seller conversation, or an order-cancellation action.
45. **Order handoff:** Explain that the marketplace records offer acceptance; delivery coordination takes place outside Talel.
46. **Dialogs:** Use advanced accessible dialogs:
   - Close button.
   - Backdrop and Escape dismissal where appropriate.
   - Focus trapping and focus restoration.
   - Semantic labels.
   - Responsive layouts.
   - Polished animations.
47. **Toast notifications:** Provide premium toasts for success, error, warning, and informational messages. Include screen-reader announcements, accessible dismissal, automatic dismissal, queuing, subtle animation, and optional Undo, Retry, or View actions.

## 8. Validation and Workflow Reliability

48. **Validation:** Use smart progressive validation. Display errors beside relevant fields, preserve entered data, and provide a clear summary after failed submission.
49. **No eligible sellers:** Accept the request and show “Waiting for sellers.” Notify the client when an eligible seller becomes available or responds.
50. **Wizard navigation:** Allow flexible navigation across all steps, including incomplete steps. Submission is permitted only when mandatory fields are valid.

## 9. Responsive Design, Performance, and Accessibility

51. **Responsive layouts:** Provide dedicated desktop, tablet, and mobile layouts with touch-friendly mobile controls.
52. **Animations:** Use premium animations, including smooth page transitions, interactive cards, polished form transitions, and micro-interactions. Keep animations lightweight and respect reduced-motion preferences.
53. **Performance and loading:** Provide skeletons, transitions, empty states, safe optimistic UI, pagination or infinite scrolling, and graceful retry behavior. Preserve data consistency.
54. **Accessibility:** Target WCAG 2.2 AA. Support keyboard and screen-reader navigation, semantic markup, visible focus, sufficient contrast, reduced motion, and automated plus manual accessibility testing.

## 10. Implementation Priority

55. **Implementation order — Priority B:**
   1. Critical functionality first.
   2. Profile.
   3. Request wizard.
   4. Orders.
   5. Search and notifications.
   6. Shared components.
   7. Final visual polish.

---

## Implementation Rules

1. This specification describes the approved target experience, not necessarily the current application capabilities.
2. The existing Client audit must be used to identify implementation gaps, not to remove or silently change approved decisions.
3. Before implementing a capability, inspect its existing frontend, API, backend validation, data model, and tests.
4. If an approved decision cannot be supported by the current backend, document the exact gap. Do not silently modify backend behavior or invent API capabilities.
5. Historical request and order records must remain consistent.
6. Preserve existing security, authorization, verification, and marketplace business rules.
7. Do not modify Seller or Admin product behavior as a consequence of Client-specific decisions.
8. Do not modify the Auth application as part of this Client redesign.
9. Any required backend changes must be identified separately and require explicit approval.
10. No existing functionality may be removed merely to simplify the redesign.

**This document is the authoritative reference for the Client redesign.**
