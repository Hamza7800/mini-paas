"use client";

import Link from "next/link";
import {useRouter} from "nextjs-toploader/app";
import {Controller, useForm} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import { Container, Loader2 } from "lucide-react";
import {
    Button,
    Card,
    Description,
    FieldError,
    Input,
    Label,
    TextField,
    toast,
} from "@heroui/react";
import {authClient} from "@/server/better-auth/auth-client";
import {signupSchema, SignupSchemaType} from "@/zod-schema/auth";

export default function SignupForm() {
    const router = useRouter();

    const form = useForm<SignupSchemaType>({
        resolver: zodResolver(signupSchema),
        defaultValues: {
            name: "",
            email: "",
            password: "",
        },
        mode: "onTouched",
    });

    const {isSubmitting} = form.formState;

    const onSubmit = async (values: SignupSchemaType) => {
        const {error} = await authClient.signUp.email({
            name: values.name,
            email: values.email,
            password: values.password,
            callbackURL: "/dashboard",
        });

        if (error) {
            toast(error.message ?? "Unable to create account", {
                variant: "danger",
            });
            return;
        }

        toast("Account created! Redirecting...", {
            variant: "success",
        });

        router.push("/dashboard");
        router.refresh();
    };

    return (
        <div className="min-h-screen flex items-center justify-center px-4 py-8 bg-background">
            <Card className="w-full max-w-md p-6">
                <Card.Header className="flex flex-col items-center space-y-1 text-center pb-6">
                    <div className="flex justify-center mb-2">
                        <div className="rounded-full bg-surface-secondary p-2.5">
                            <Container className="h-6 w-6 text-foreground"/>
                        </div>
                    </div>
                    <Card.Title className="text-2xl font-bold">
                        Create an account
                    </Card.Title>
                    <Card.Description className="text-muted-foreground">
                        Deploy public GitHub repositories inside isolated containers
                    </Card.Description>
                </Card.Header>

                <form
                    noValidate
                    onSubmit={form.handleSubmit(onSubmit)}
                    className="flex flex-col gap-4"
                >
                    <Card.Content className="flex flex-col gap-4 p-0">
                        <Controller
                            control={form.control}
                            name="name"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="signup-name">Full Name</Label>
                                    <Input
                                        ref={field.ref}
                                        id="signup-name"
                                        placeholder="Jane Doe"
                                        variant={"secondary"}
                                        autoComplete="name"
                                    />
                                    <FieldError>{fieldState.error?.message}</FieldError>
                                </TextField>
                            )}
                        />

                        <Controller
                            control={form.control}
                            name="email"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    type="email"
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="signup-email">Email</Label>
                                    <Input
                                        ref={field.ref}
                                        variant={"secondary"}
                                        id="signup-email"
                                        placeholder="you@example.com"
                                        autoComplete="email"
                                    />
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />

                        <Controller
                            control={form.control}
                            name="password"
                            render={({field, fieldState}) => (
                                <TextField
                                    isInvalid={fieldState.invalid}
                                    isRequired
                                    name={field.name}
                                    type="password"
                                    value={field.value}
                                    onBlur={field.onBlur}
                                    onChange={field.onChange}
                                >
                                    <Label htmlFor="signup-password">Password</Label>
                                    <Input
                                        ref={field.ref}
                                        id="signup-password"
                                        variant={"secondary"}
                                        placeholder="••••••••"
                                        autoComplete="new-password"
                                    />
                                    <Description className={"text-foreground/30"}>Must be at least 8
                                        characters</Description>
                                    {fieldState.error?.message && (
                                        <FieldError>{fieldState.error.message}</FieldError>
                                    )}
                                </TextField>
                            )}
                        />
                    </Card.Content>

                    <Card.Footer className="flex flex-col gap-4 p-0 pt-2">
                        <Button type="submit" className="w-full" isDisabled={isSubmitting}>
                            {isSubmitting && (
                                <Loader2 className="mr-2 h-4 w-4 animate-spin"/>
                            )}
                            {isSubmitting ? "Creating account..." : "Sign up"}
                        </Button>

                        <p className="text-sm text-center text-muted-foreground">
                            Already have an account?{" "}
                            <Link
                                href="/auth/login"
                                className="font-medium text-primary hover:underline"
                            >
                                Log in
                            </Link>
                        </p>
                    </Card.Footer>
                </form>
            </Card>
        </div>
    );
}
