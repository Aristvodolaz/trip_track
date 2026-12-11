import { IsEmail, IsIn, IsString, Length, MaxLength } from 'class-validator';

export class SignupDto {
  @IsString() @Length(2, 120) orgName!: string;
  @IsEmail() @MaxLength(200) email!: string;
  @IsString() @Length(10, 200) password!: string;
  @IsString() @Length(2, 120) name!: string;
}

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @Length(1, 200) password!: string;
}

export class InviteDto {
  @IsEmail() @MaxLength(200) email!: string;
  @IsIn(['ADMIN', 'PLANNER', 'VIEWER']) role!: 'ADMIN' | 'PLANNER' | 'VIEWER';
}

export class AcceptInvitationDto {
  @IsString() @Length(10, 200) token!: string;
  @IsString() @Length(2, 120) name!: string;
  @IsString() @Length(10, 200) password!: string;
}
