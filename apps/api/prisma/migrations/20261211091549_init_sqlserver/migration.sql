BEGIN TRY

BEGIN TRAN;

-- CreateTable
CREATE TABLE [dbo].[Organization] (
    [id] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [synthetic] BIT NOT NULL CONSTRAINT [Organization_synthetic_df] DEFAULT 0,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Organization_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Organization_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[User] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [email] NVARCHAR(320) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [passwordHash] NVARCHAR(300) NOT NULL,
    [role] NVARCHAR(20) NOT NULL,
    [failedLogins] INT NOT NULL CONSTRAINT [User_failedLogins_df] DEFAULT 0,
    [lockedUntil] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [User_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [User_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [User_email_key] UNIQUE NONCLUSTERED ([email])
);

-- CreateTable
CREATE TABLE [dbo].[Invitation] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [email] NVARCHAR(320) NOT NULL,
    [role] NVARCHAR(20) NOT NULL,
    [tokenHash] NVARCHAR(64) NOT NULL,
    [expiresAt] DATETIME2 NOT NULL,
    [acceptedAt] DATETIME2,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Invitation_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Invitation_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Invitation_tokenHash_key] UNIQUE NONCLUSTERED ([tokenHash])
);

-- CreateTable
CREATE TABLE [dbo].[Employee] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [code] NVARCHAR(64) NOT NULL,
    [name] NVARCHAR(200) NOT NULL,
    [department] NVARCHAR(200) NOT NULL CONSTRAINT [Employee_department_df] DEFAULT '',
    [role] NVARCHAR(200) NOT NULL CONSTRAINT [Employee_role_df] DEFAULT '',
    [skills] NVARCHAR(max) NOT NULL CONSTRAINT [Employee_skills_df] DEFAULT '{}',
    [focusFactor] FLOAT(53) NOT NULL CONSTRAINT [Employee_focusFactor_df] DEFAULT 0.8,
    [workStartMinute] INT NOT NULL CONSTRAINT [Employee_workStartMinute_df] DEFAULT 540,
    [workEndMinute] INT NOT NULL CONSTRAINT [Employee_workEndMinute_df] DEFAULT 1080,
    [workingWeekdays] NVARCHAR(max) NOT NULL CONSTRAINT [Employee_workingWeekdays_df] DEFAULT '[0,1,2,3,4]',
    [utcOffsetMinutes] INT NOT NULL CONSTRAINT [Employee_utcOffsetMinutes_df] DEFAULT 0,
    [maxWip] INT NOT NULL CONSTRAINT [Employee_maxWip_df] DEFAULT 3,
    [availableForTasks] BIT NOT NULL CONSTRAINT [Employee_availableForTasks_df] DEFAULT 1,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Employee_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Employee_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Employee_orgId_code_key] UNIQUE NONCLUSTERED ([orgId],[code])
);

-- CreateTable
CREATE TABLE [dbo].[Absence] (
    [id] NVARCHAR(64) NOT NULL,
    [employeeId] NVARCHAR(64) NOT NULL,
    [start] DATE NOT NULL,
    [end] DATE NOT NULL,
    [reason] NVARCHAR(500) NOT NULL CONSTRAINT [Absence_reason_df] DEFAULT '',
    CONSTRAINT [Absence_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Meeting] (
    [id] NVARCHAR(64) NOT NULL,
    [employeeId] NVARCHAR(64) NOT NULL,
    [weekdays] NVARCHAR(max) NOT NULL,
    [startMinute] INT NOT NULL,
    [durationMinutes] INT NOT NULL,
    CONSTRAINT [Meeting_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[Task] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [code] NVARCHAR(64) NOT NULL,
    [title] NVARCHAR(300) NOT NULL,
    [project] NVARCHAR(100) NOT NULL CONSTRAINT [Task_project_df] DEFAULT 'DEFAULT',
    [taskType] NVARCHAR(50) NOT NULL CONSTRAINT [Task_taskType_df] DEFAULT 'GENERAL',
    [status] NVARCHAR(30) NOT NULL CONSTRAINT [Task_status_df] DEFAULT 'BACKLOG',
    [priority] NVARCHAR(30) NOT NULL CONSTRAINT [Task_priority_df] DEFAULT 'MEDIUM',
    [businessValue] INT NOT NULL CONSTRAINT [Task_businessValue_df] DEFAULT 5,
    [complexity] INT NOT NULL CONSTRAINT [Task_complexity_df] DEFAULT 3,
    [estimateHours] FLOAT(53),
    [remainingHours] FLOAT(53),
    [requiredSkills] NVARCHAR(max) NOT NULL CONSTRAINT [Task_requiredSkills_df] DEFAULT '{}',
    [dependsOn] NVARCHAR(max) NOT NULL CONSTRAINT [Task_dependsOn_df] DEFAULT '[]',
    [deadline] DATE,
    [deadlineType] NVARCHAR(30) NOT NULL CONSTRAINT [Task_deadlineType_df] DEFAULT 'NONE',
    [earliestStart] DATE,
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Task_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [Task_pkey] PRIMARY KEY CLUSTERED ([id]),
    CONSTRAINT [Task_orgId_code_key] UNIQUE NONCLUSTERED ([orgId],[code])
);

-- CreateTable
CREATE TABLE [dbo].[Plan] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [createdById] NVARCHAR(64) NOT NULL,
    [status] NVARCHAR(20) NOT NULL CONSTRAINT [Plan_status_df] DEFAULT 'QUEUED',
    [inputJson] NVARCHAR(max) NOT NULL,
    [resultJson] NVARCHAR(max),
    [error] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [Plan_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    [finishedAt] DATETIME2,
    CONSTRAINT [Plan_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateTable
CREATE TABLE [dbo].[AuditLog] (
    [id] NVARCHAR(64) NOT NULL,
    [orgId] NVARCHAR(64) NOT NULL,
    [actorId] NVARCHAR(64),
    [action] NVARCHAR(100) NOT NULL,
    [entity] NVARCHAR(50) NOT NULL,
    [entityId] NVARCHAR(64),
    [details] NVARCHAR(max),
    [createdAt] DATETIME2 NOT NULL CONSTRAINT [AuditLog_createdAt_df] DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT [AuditLog_pkey] PRIMARY KEY CLUSTERED ([id])
);

-- CreateIndex
CREATE NONCLUSTERED INDEX [AuditLog_orgId_createdAt_idx] ON [dbo].[AuditLog]([orgId], [createdAt]);

-- AddForeignKey
ALTER TABLE [dbo].[User] ADD CONSTRAINT [User_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Invitation] ADD CONSTRAINT [Invitation_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Employee] ADD CONSTRAINT [Employee_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Absence] ADD CONSTRAINT [Absence_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Meeting] ADD CONSTRAINT [Meeting_employeeId_fkey] FOREIGN KEY ([employeeId]) REFERENCES [dbo].[Employee]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Task] ADD CONSTRAINT [Task_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Plan] ADD CONSTRAINT [Plan_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE [dbo].[Plan] ADD CONSTRAINT [Plan_createdById_fkey] FOREIGN KEY ([createdById]) REFERENCES [dbo].[User]([id]) ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE [dbo].[AuditLog] ADD CONSTRAINT [AuditLog_orgId_fkey] FOREIGN KEY ([orgId]) REFERENCES [dbo].[Organization]([id]) ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT TRAN;

END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
