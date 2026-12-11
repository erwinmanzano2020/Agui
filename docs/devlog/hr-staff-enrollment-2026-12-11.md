# Staff Enrollment

The owner approved pausing Operations and activating HR for this local slice on 2026-12-11. The [Roadmap](../../agui-starter/docs/Agui%20Roadmap%20Plan.md) records the phase decision. The [HR Master Plan](../hr/hr-master-plan.md) governs identity review and tenant scope.

House-wide HR owners and managers can open Employees → Staff Enrollment and generate a link for their business. They can copy the link when it is created, replace it, or turn it off. The link expires after seven days. Submissions already received remain available when a link is replaced or turned off.

Staff can submit their full name and at least one contact method while signed out. The link identifies the House. It does not confer sign-in access or create an Entity. Pending enrollments have no branch assignment. Only HR owners and managers with House-wide access can see the queue.

Review enrollment prefills the existing Add Employee form. HR runs the same House-scoped lookup and explicit identity review, then chooses the branch and enters job details. The employee row keeps a reference to the enrollment. Creating the identity when needed, inserting the employee, and completing the enrollment happen in the same database transaction. A failed write leaves the enrollment pending and rolls back the new identity so HR can retry with the same contact details.

Local verification covers anonymous submission, shared contact details, token replacement and revocation, House-scoped reads, employee save and rollback, and the browser handoff into Add Employee. Production release and broader HR work require their own approval.

The copied local workspace data exposed a collision between the existing per-House employee-code counter and the database-wide code uniqueness rule. Local verification advanced the test House's counter beyond the existing codes. The employee-code generator is outside this slice.

Release preflight confirmed that the live House membership table lacked RLS and had client write grants. The invitation migration removes those grants where RLS is absent, so the enrollment queue can trust House membership. Existing business creation assigns the owner through a trusted server write after the authorized House insert. HR identity lookup and reuse keep their signatures and narrow results to the selected House.
