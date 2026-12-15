BEGIN TRY
BEGIN TRAN;

-- AlterTable
ALTER TABLE [dbo].[Employee] ADD [userId] NVARCHAR(64);

-- CreateIndex (обычный, не уникальный: в SQL Server уникальный индекс не допускает несколько NULL)
CREATE INDEX [Employee_userId_idx] ON [dbo].[Employee]([userId]);

COMMIT TRAN;
END TRY
BEGIN CATCH

IF @@TRANCOUNT > 0
BEGIN
    ROLLBACK TRAN;
END;
THROW

END CATCH
